"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  ShieldCheck,
  Wallet as WalletIcon,
  RefreshCw,
  AlertCircle,
  Receipt,
  Loader2,
  Plus,
  CreditCard,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { cn } from "@/lib/utils";
import type { WalletData } from "./types";
import { formatDZD } from "./types";
import { useBodyScrollLock } from "@/lib/use-body-scroll-lock";

interface WalletViewProps {
  refreshKey: number;
  onLoaded?: (walletBalance: number) => void;
  /** الانتقال إلى قسم الهوية عند اعتراض بوابة KYC (15-KYC-KYB) */
  onGoIdentity?: () => void;
}

// ═══════ قضيب التعبئة الموحّد: بطاقة عبر Chargily Pay (البوابة الوحيدة) ═══════
type TopupStage = "form" | "sandbox_card";

interface PendingTopup {
  paymentId: string;
  amount: number;
}

export function WalletView({ refreshKey, onLoaded, onGoIdentity }: WalletViewProps) {
  const [data, setData] = useState<WalletData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // إجراءات المحفظة: تعبئة / سحب / تحويل
  const [dialog, setDialog] = useState<"topup" | "withdraw" | "transfer" | null>(null);

  // قفل تمرير الخلفية طالما حوار عملية مالية مفتوح
  useBodyScrollLock(dialog !== null);

  const [amount, setAmount] = useState("5000");
  const [recipient, setRecipient] = useState("");
  const [note, setNote] = useState("");
  const [method, setMethod] = useState("baridimob");
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [kycBlocked, setKycBlocked] = useState(false);

  // ── مسار التعبئة عبر البوابة الوحيدة (Chargily Pay) ──
  const [topupStage, setTopupStage] = useState<TopupStage>("form");
  const [pendingTopup, setPendingTopup] = useState<PendingTopup | null>(null);

  // (7-a) حل المستقبِل بمعرّف بشري (بريد أو هاتف) قبل التحويل — GET resolve-recipient
  const [resolvedRecipient, setResolvedRecipient] = useState<{
    id: string;
    name: string;
    isVerified: boolean;
  } | null>(null);
  const [resolving, setResolving] = useState(false);

  const load = useCallback(() => {
    fetch("/api/wallet")
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setData(json);
        setError(null);
        onLoaded?.(json.walletBalance);
      })
      .catch(() => {
        setError("تعذّر تحميل المحفظة — حاول مجدداً");
      })
      .finally(() => {
        setLoading(false);
      });
  }, [onLoaded]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const closeDialog = useCallback(() => {
    setDialog(null);
    setTopupStage("form");
    setPendingTopup(null);
    setActionError(null);
  }, []);

  // (7-a) تحقق من المستقبِل بالبريد أو الهاتف ثم عرض اسمه قبل التحويل
  const resolveRecipient = useCallback(async () => {
    const identifier = recipient.trim();
    if (identifier.length < 3) {
      setActionError("المعرّف قصير جداً — أدخل بريداً أو هاتفاً");
      return;
    }
    setResolving(true);
    setActionError(null);
    try {
      const res = await fetch(
        `/api/wallet/resolve-recipient?identifier=${encodeURIComponent(identifier)}`
      );
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        setResolvedRecipient(null);
        setActionError(payload?.error ?? "تعذّر التحقق من المستقبِل");
        return;
      }
      setResolvedRecipient(
        payload?.recipient
          ? {
              id: payload.recipient.id as string,
              name: payload.recipient.name as string,
              isVerified: Boolean(payload.recipient.isVerified),
            }
          : null
      );
    } catch {
      setActionError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setResolving(false);
    }
  }, [recipient]);

  // ── بدء التعبئة لدى البوابة الوحيدة (لا قيد هنا — التسوية عند حدث البوابة) ──
  const initiateTopup = useCallback(async () => {
    setBusy(true);
    setActionError(null);
    try {
      const res = await fetch("/api/wallet/topup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: Number(amount) }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        if (payload?.code === "KYC_REQUIRED") {
          setKycBlocked(true);
          closeDialog();
          return;
        }
        setActionError(payload?.error ?? "تعذّر بدء عملية التعبئة");
        return;
      }
      if (payload.mode === "chargily_redirect" && payload.checkoutUrl) {
        window.location.href = payload.checkoutUrl as string;
        return;
      }
      if (payload.mode === "sandbox_card") {
        setPendingTopup({ paymentId: payload.paymentId, amount: payload.amount });
        setTopupStage("sandbox_card");
        return;
      }
      setActionError("استجابة بوابة غير معروفة");
    } catch {
      setActionError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setBusy(false);
    }
  }, [amount]);

  // ── تأكيد البوابة: محاكاة sandbox (بيئة الاختبار فقط) ──
  const confirmTopup = useCallback(async () => {
    if (!pendingTopup) return;
    setBusy(true);
    setActionError(null);
    try {
      const res = await fetch("/api/wallet/topup/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentId: pendingTopup.paymentId,
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        setActionError(payload?.error ?? "تعذّر تأكيد التعبئة");
        return;
      }
      closeDialog();
      setFlash(`تمت التعبئة — رصيدك الآن ${formatDZD(payload.walletBalance)}`);
      load();
    } catch {
      setActionError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setBusy(false);
    }
  }, [pendingTopup, closeDialog, load]);

  const runWalletAction = useCallback(
    async (kind: "withdraw" | "transfer") => {
      setBusy(true);
      setActionError(null);
      try {
        const body: Record<string, unknown> = { amount: Number(amount) };
        if (kind === "withdraw") body.method = method;
        if (kind === "transfer") {
          if (resolvedRecipient?.id) body.recipientId = resolvedRecipient.id;
          else body.recipientEmail = recipient.trim();
          if (note.trim()) body.note = note.trim();
        }
        const res = await fetch(`/api/wallet/${kind}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const payload = await res.json().catch(() => null);
        if (!res.ok) {
          if (payload?.code === "KYC_REQUIRED") {
            setKycBlocked(true);
            closeDialog();
            return;
          }
          setActionError(payload?.error ?? "تعذّر تنفيذ العملية");
          return;
        }
        closeDialog();
        setFlash(
          kind === "withdraw"
            ? `طلب سحب ${formatDZD(Number(amount))} مسجّل — التحويل خلال 48 ساعة`
            : `تم التحويل بنجاح إلى ${recipient.trim()}`
        );
        setRecipient("");
        setNote("");
        setResolvedRecipient(null);
        load();
      } catch {
        setActionError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
      } finally {
        setBusy(false);
      }
    },
    [amount, method, recipient, note, resolvedRecipient, load, closeDialog]
  );

  return (
    <section aria-label="المحفظة والمعاملات" className="w-full max-w-4xl space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-3 text-lg font-black text-white">
          <WalletIcon className="h-5 w-5 text-sovereign-gold" />
          المحفظة السيادية
        </h2>
        <button
          onClick={() => {
            setLoading(true);
            load();
          }}
          aria-label="تحديث المحفظة"
          className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 text-white/50 transition hover:border-sovereign-gold/40 hover:text-sovereign-gold"
        >
          <RefreshCw className="h-4 w-4" />
        </button>
      </div>

      {loading && !data && (
        <div className="space-y-4">
          <Skeleton className="h-36 w-full rounded-[32px] bg-white/10" />
          <Skeleton className="h-64 w-full rounded-[24px] bg-white/10" />
        </div>
      )}

      {error && (
        <div className="flex items-center gap-3 rounded-[24px] border border-red-500/30 bg-red-500/10 p-6">
          <AlertCircle className="h-5 w-5 text-red-400" />
          <p className="text-sm font-bold text-red-300">{error}</p>
        </div>
      )}

      {/* بطاقة إرشادية عند اعتراض بوابة KYC (15-KYC-KYB) — توجيه إلى قسم الهوية */}
      {kycBlocked && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[24px] border border-sovereign-gold/30 bg-sovereign-gold/10 p-5"
        >
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-5 w-5 shrink-0 text-sovereign-gold" />
            <div>
              <p className="text-xs font-black text-sovereign-gold">
                العمليات المالية تتطلب توثيق الهوية (KYC)
              </p>
              <p className="mt-1 text-[11px] font-bold text-white/50">
                وثّق هويتك من قسم الهوية — ثم أعد التعبئة أو السحب.
              </p>
            </div>
          </div>
          {onGoIdentity && (
            <SovereignButton
              variant="secondary"
              size="sm"
              onClick={() => {
                setKycBlocked(false);
                onGoIdentity();
              }}
            >
              الذهاب إلى الهوية
            </SovereignButton>
          )}
        </div>
      )}

      {data && (
        <>
          {/* Balance cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="relative overflow-hidden rounded-[32px] border border-sovereign-gold/25 bg-gradient-to-br from-sovereign-obsidian to-sovereign-black p-6">
              <div className="animate-[gold-pulse_3s_ease-in-out_infinite] absolute inset-0" />
              <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white/40">
                رصيد المحفظة
              </span>
              <p className="mt-2 text-3xl font-black text-sovereign-gold">
                {formatDZD(data.walletBalance)}
              </p>
            </div>
            <div className="rounded-[32px] border border-white/10 bg-sovereign-obsidian/60 p-6">
              <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white/40">
                محتجز في الضمان
              </span>
              <p className="mt-2 flex items-center gap-2 text-2xl font-black text-white">
                <ShieldCheck className="h-5 w-5 text-sovereign-gold/70" />
                {formatDZD(data.escrowHeld)}
              </p>
              <p className="mt-1 text-[10px] text-white/35">
                عبر {data.activeEscrowCount} حجز نشط
              </p>
            </div>
            <div className="rounded-[32px] border border-white/10 bg-sovereign-obsidian/60 p-6">
              <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white/40">
                درجة الثقة
              </span>
              <p className="mt-2 text-2xl font-black text-white">{data.trustScore} / 100</p>
            </div>
          </div>

          {/* ── أزرار العمليات المالية ── */}
          <div className="flex flex-wrap items-center gap-3">
            <SovereignButton
              variant="primary"
              size="sm"
              onClick={() => {
                setActionError(null);
                setTopupStage("form");
                setDialog("topup");
              }}
            >
              <Plus className="h-4 w-4" />
              تعبئة المحفظة
            </SovereignButton>
            <SovereignButton
              variant="secondary"
              size="sm"
              onClick={() => {
                setActionError(null);
                setDialog("withdraw");
              }}
            >
              <ArrowUpRight className="h-4 w-4" />
              سحب
            </SovereignButton>
            <SovereignButton
              variant="secondary"
              size="sm"
              onClick={() => {
                setActionError(null);
                setDialog("transfer");
              }}
            >
              <ArrowLeftRight className="h-4 w-4" />
              تحويل
            </SovereignButton>
          </div>

          {flash && (
            <div
              role="status"
              className="flex items-center justify-between gap-3 rounded-[24px] border border-emerald-500/30 bg-emerald-500/10 p-4"
            >
              <p className="text-xs font-bold text-emerald-300">{flash}</p>
              <button
                onClick={() => setFlash(null)}
                aria-label="إغلاق"
                className="text-emerald-300/60 hover:text-emerald-200"
              >
                ✕
              </button>
            </div>
          )}

          {actionError && (
            <div
              role="alert"
              className="flex items-center gap-3 rounded-[24px] border border-red-500/30 bg-red-500/10 p-4"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
              <p className="text-xs font-bold text-red-300">{actionError}</p>
            </div>
          )}

          {/* Ledger */}
          <div className="rounded-[28px] border border-white/10 bg-sovereign-obsidian/60 p-5">
            <h3 className="mb-4 flex items-center gap-2 text-sm font-black text-white/80">
              <Receipt className="h-4 w-4 text-sovereign-gold" />
              سجل المعاملات
            </h3>

            {data.transactions.length === 0 ? (
              <p className="py-8 text-center text-xs font-bold text-white/40">
                لا توجد معاملات بعد — أنشئ حجزاً لترى الضمان هنا
              </p>
            ) : (
              <ul className="max-h-96 space-y-2 overflow-y-auto pl-1">
                {data.transactions.map((t) => {
                  const isEscrow = t.type.startsWith("ESCROW_");
                  const isIn =
                    t.type === "INCOME" ||
                    t.type === "DEPOSIT" ||
                    t.type === "ESCROW_REFUNDED" ||
                    t.type === "ESCROW_RELEASED";
                  return (
                    <li
                      key={t.id}
                      className="flex items-center gap-4 rounded-2xl border border-white/5 bg-white/[0.02] p-4"
                    >
                      <span
                        className={cn(
                          "flex h-10 w-10 shrink-0 items-center justify-center rounded-full border",
                          isEscrow
                            ? "border-sovereign-gold/30 bg-sovereign-gold/10 text-sovereign-gold"
                            : isIn
                              ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-300"
                              : "border-white/15 bg-white/5 text-white/60"
                        )}
                      >
                        {isEscrow ? (
                          <ShieldCheck className="h-4 w-4" />
                        ) : isIn ? (
                          <ArrowDownLeft className="h-4 w-4" />
                        ) : (
                          <ArrowUpRight className="h-4 w-4" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-black text-white/85">
                          {t.typeLabel}
                        </p>
                        <p className="truncate text-[11px] text-white/40">
                          {t.note ?? "—"}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 text-sm font-black",
                          isIn ? "text-emerald-300" : "text-white/70"
                        )}
                        dir="ltr"
                      >
                        {isIn ? "+" : "−"}
                        {formatDZD(t.amount)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      )}

      {/* ═══ حوارات العمليات المالية ═══ */}
      {dialog && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 overflow-y-auto bg-sovereign-black/80 backdrop-blur-sm"
          onClick={() => closeDialog()}
        >
          <div className="flex min-h-full items-center justify-center p-4 pt-site-header">
          <div
            dir="rtl"
            className="w-full max-w-md rounded-[28px] border border-sovereign-gold/25 bg-sovereign-obsidian/95 p-6 text-white shadow-[0_0_60px_rgba(0,0,0,0.6)]"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="mb-4 text-base font-black tracking-tight text-sovereign-gold">
              {dialog === "topup"
                ? "تعبئة المحفظة عبر Chargily Pay"
                : dialog === "withdraw"
                  ? "سحب من المحفظة"
                  : "تحويل إلى مستخدم"}
            </h3>

            {/* ═══════════════════════════════════════════════════════
                مسار التعبئة: نموذج البدء → جلسة البوابة الوحيدة
                ═══════════════════════════════════════════════════════ */}
            {dialog === "topup" && topupStage === "form" && (
              <>
                <div className="space-y-1.5">
                  <label
                    htmlFor="amount"
                    className="text-[10px] font-black uppercase tracking-[0.15em] text-white/55"
                  >
                    المبلغ (دج)
                  </label>
                  <input
                    id="amount"
                    type="number"
                    dir="ltr"
                    min={500}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="h-11 w-full rounded-2xl border border-white/10 bg-white/5 px-4 text-sm text-white focus-visible:ring-sovereign-gold"
                  />
                  <div className="flex flex-wrap gap-2 pt-1">
                    {[1000, 5000, 10000, 25000].map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setAmount(String(v))}
                        className="rounded-xl border border-white/10 px-4 py-1.5 text-[11px] font-bold text-white/60 transition hover:border-sovereign-gold/40 hover:text-sovereign-gold"
                      >
                        {v.toLocaleString("ar-DZ")} دج
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mt-4 space-y-2">
                  <span className="text-[10px] font-black uppercase tracking-[0.15em] text-white/55">
                    بوابة الدفع
                  </span>
                  <div className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-sovereign-gold bg-sovereign-gold/15 px-4 text-xs font-black text-sovereign-gold">
                    <CreditCard className="h-4 w-4" />
                    بطاقة CIB / EDAHABIA — عبر Chargily Pay
                  </div>
                  <p className="text-[10px] leading-relaxed text-white/35">
                    بوابة الدفع الوحيدة — كل وسائل الدفع في الجزائر عبر Chargily Pay، والقيد يتم عبر تأكيد البوابة الموقّع (webhook)
                  </p>
                </div>
              </>
            )}

            {/* ── بطاقة sandbox: جلسة محاكاة حدث البوابة ── */}
            {dialog === "topup" && topupStage === "sandbox_card" && pendingTopup && (
              <div className="space-y-3">
                <div className="rounded-2xl border border-sovereign-gold/25 bg-sovereign-gold/5 p-4">
                  <p className="text-[10px] font-black uppercase tracking-[0.15em] text-white/50">
                    جلسة دفع تجريبية
                  </p>
                  <p className="mt-1 text-lg font-black text-sovereign-gold" dir="ltr">
                    {formatDZD(pendingTopup.amount)}
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-white/50">
                    بوابة Chargily غير مهيّأة في هذه البيئة — التالي محاكاة مصرّح بها لحدث
                    البوابة، ويُقيَّد الرصيد عبر نفس مسار التسوية الموحد (لا قيد مباشر).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTopupStage("form")}
                  className="text-[11px] font-bold text-white/50 underline underline-offset-4 transition hover:text-white/80"
                >
                  رجوع — تغيير المبلغ
                </button>
              </div>
            )}

            {dialog === "transfer" && (
              <div className="mb-3 space-y-1.5">
                <label
                  htmlFor="recipient"
                  className="text-[10px] font-black uppercase tracking-[0.15em] text-white/55"
                >
                  بريد أو هاتف المستقبِل
                </label>
                <div className="flex gap-2">
                  <input
                    id="recipient"
                    type="text"
                    dir="ltr"
                    value={recipient}
                    onChange={(e) => {
                      setRecipient(e.target.value);
                      setResolvedRecipient(null);
                    }}
                    placeholder="user@standard.dz أو 0770 000 000"
                    className="h-11 w-full rounded-2xl border border-white/10 bg-white/5 px-4 text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
                  />
                  <button
                    type="button"
                    onClick={() => void resolveRecipient()}
                    disabled={resolving || busy}
                    aria-label="التحقق من المستقبِل"
                    className="flex h-11 shrink-0 items-center gap-1.5 rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10 px-4 text-[11px] font-black text-sovereign-gold transition hover:bg-sovereign-gold/20 disabled:opacity-50"
                  >
                    {resolving ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-4 w-4" />
                    )}
                    تحقّق
                  </button>
                </div>
                {resolvedRecipient && (
                  <div
                    role="status"
                    className="flex items-center justify-between rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5"
                  >
                    <span className="text-[11px] font-bold text-emerald-300">
                      المستقبِل: {resolvedRecipient.name}
                      {resolvedRecipient.isVerified ? " — موثّق" : ""}
                    </span>
                    <button
                      type="button"
                      onClick={() => setResolvedRecipient(null)}
                      aria-label="إلغاء التحديد"
                      className="text-emerald-300/60 transition hover:text-emerald-200"
                    >
                      ✕
                    </button>
                  </div>
                )}
              </div>
            )}

            {dialog !== "topup" && (
              <div className="space-y-1.5">
                <label
                  htmlFor="amount"
                  className="text-[10px] font-black uppercase tracking-[0.15em] text-white/55"
                >
                  المبلغ (دج)
                </label>
                <input
                  id="amount"
                  type="number"
                  dir="ltr"
                  min={1}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="h-11 w-full rounded-2xl border border-white/10 bg-white/5 px-4 text-sm text-white focus-visible:ring-sovereign-gold"
                />
              </div>
            )}

            {dialog === "withdraw" && (
              <div className="mt-3 space-y-2">
                <span className="text-[10px] font-black uppercase tracking-[0.15em] text-white/55">
                  وسيلة السحب
                </span>
                <div className="flex flex-wrap gap-2">
                  {[
                    { id: "baridimob", label: "بريدي موب" },
                    { id: "ccp", label: "CCP" },
                    { id: "bank_card", label: "بطاقة بنكية" },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setMethod(m.id)}
                      className={cn(
                        "min-h-11 rounded-xl border px-5 text-xs font-bold transition",
                        method === m.id
                          ? "border-sovereign-gold bg-sovereign-gold/15 text-sovereign-gold"
                          : "border-white/10 text-white/60 hover:border-sovereign-gold/40"
                      )}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {dialog === "transfer" && (
              <div className="mt-3">
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="ملاحظة (اختياري)"
                  className="h-11 w-full rounded-2xl border border-white/10 bg-white/5 px-4 text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
                />
              </div>
            )}

            {actionError && (
              <p className="mt-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-3 text-[11px] font-bold text-red-300">
                {actionError}
              </p>
            )}

            {/* زر التنفيذ حسب المسار */}
            {dialog === "topup" ? (
              <SovereignButton
                variant="primary"
                size="md"
                className="mt-4 w-full"
                disabled={busy}
                onClick={() =>
                  void (topupStage === "form"
                    ? initiateTopup()
                    : confirmTopup())
                }
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : topupStage === "form" ? (
                  <Plus className="h-4 w-4" />
                ) : (
                  <ShieldCheck className="h-4 w-4" />
                )}
                {topupStage === "form"
                  ? "المتابعة لدى البوابة"
                  : "تأكيد الدفع — محاكاة البوابة"}
              </SovereignButton>
            ) : (
              <SovereignButton
                variant="primary"
                size="md"
                className="mt-4 w-full"
                disabled={busy}
                onClick={() => void runWalletAction(dialog)}
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : dialog === "withdraw" ? (
                  <ArrowUpRight className="h-4 w-4" />
                ) : (
                  <ArrowLeftRight className="h-4 w-4" />
                )}
                {dialog === "withdraw" ? "تقديم طلب السحب" : "تحويل الآن"}
              </SovereignButton>
            )}

            <p className="mt-2 text-center text-[10px] leading-relaxed text-white/35">
              {dialog === "topup"
                ? topupStage === "form"
                  ? "السقف 100,000 دج للدفعة — القيد يتم فقط عند تأكيد بوابة Chargily الموقّع"
                  : "لا يُقيَّد أي رصيد قبل حدث البوابة — مسار التسوية موحّد ومُدقَّق"
                : dialog === "withdraw"
                  ? "السقف 50,000 دج للطلب — تحويل يدوي خلال 48 ساعة"
                  : "السقف 10,000 دج للتحويل"}
            </p>
          </div>
          </div>
        </div>
      )}
    </section>
  );
}
