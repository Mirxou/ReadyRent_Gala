"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Fingerprint,
  ShieldCheck,
  BadgeCheck,
  Users,
  RefreshCw,
  AlertCircle,
  Loader2,
  Vote,
  Sparkles,
  Camera,
  Undo2,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { GlassPanel } from "@/shared/components/sovereign/glass-panel";
import { IdentityShield } from "@/shared/components/sovereign/identity-shield";
import { cn } from "@/lib/utils";
import { ROLE_LABELS_AR } from "@/lib/status-labels";
import type {
  CommunityMember,
  IdentityVerificationInfo,
  QueueApplicant,
} from "./types";

interface IdentityData {
  authenticated: boolean;
  me: {
    id: string;
    username: string | null;
    firstName: string | null;
    trustScore: number;
    isVerified: boolean;
    is2FaEnabled: boolean;
  } | null;
  verification: IdentityVerificationInfo | null;
  members: CommunityMember[];
  communityQueue: QueueApplicant[];
}

const VERIF_STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: "قيد الانتظار", tone: "text-amber-400" },
  ai_approved: { label: "موافقة ذكية أولية", tone: "text-sovereign-gold" },
  ai_rejected: { label: "مرفوضة من المراجعة الذكية", tone: "text-red-400" },
  community_review: { label: "مراجعة مجتمعية", tone: "text-sovereign-gold" },
  verified: { label: "هوية موثّقة", tone: "text-green-400" },
  rejected: { label: "مرفوضة", tone: "text-red-400" },
};

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

/** قسم الهوية: التوثيق + التزكية المجتمعية + قائمة التصويت. */
export function IdentityView({
  session,
  onRequireLogin,
  onTrustChanged,
}: {
  session: { id: string } | null;
  onRequireLogin: () => void;
  onTrustChanged: () => void;
}) {
  const [data, setData] = useState<IdentityData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyVote, setBusyVote] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  // نموذج تقديم التوثيق (يظهر عند غياب طلب جارٍ — أو بعد رفض سابق)
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);

  const load = useCallback(() => {
    fetch("/api/identity")
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setData(json);
        setError(null);
      })
      .catch(() => setError("تعذّر تحميل بيانات الهوية — حاول مجدداً"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load, session]);

  // تزكية عضو
  const vouch = async (memberId: string) => {
    if (!session) {
      onRequireLogin();
      return;
    }
    setBusyId(memberId);
    try {
      const res = await fetch("/api/identity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "vouch", targetId: memberId }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setFlash(json?.error ?? "تعذّرت التزكية");
        return;
      }
      setFlash("تمت التزكية بنجاح — ارتفعت درجة ثقة العضو");
      setData((prev) =>
        prev
          ? {
              ...prev,
              members: prev.members.map((m) =>
                m.id === memberId ? { ...m, vouchedByMe: true } : m
              ),
            }
          : prev
      );
      onTrustChanged();
    } catch {
      setFlash("تعذّر الاتصال بالخادم");
    } finally {
      setBusyId(null);
      setTimeout(() => setFlash(null), 3000);
    }
  };

  // تصويت موثّق على طلب توثيق
  const vote = async (verificationId: string, decision: "approve" | "reject") => {
    setBusyVote(verificationId);
    try {
      const res = await fetch("/api/identity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "vote", verificationId, vote: decision }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setFlash(json?.error ?? "تعذّر التصويت");
        return;
      }
      setFlash("سُجّل صوتك السيادي");
      load();
    } catch {
      setFlash("تعذّر الاتصال بالخادم");
    } finally {
      setBusyVote(null);
      setTimeout(() => setFlash(null), 3000);
    }
  };

  // اختيار صورة الوجه — فحص الحجم محلياً ثم قراءتها كـ data URL للمعاينة
  const onPickPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSubmitError(null);
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setPhotoDataUrl(null);
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setSubmitError("حجم الصورة يتجاوز 5 ميجابايت — اختر صورة أصغر");
      setPhotoDataUrl(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setPhotoDataUrl(String(reader.result));
    reader.onerror = () =>
      setSubmitError("تعذّرت قراءة الصورة — حاول مجدداً");
    reader.readAsDataURL(file);
  };

  // تقديم طلب التوثيق → /api/identity/submit ثم تحديث منطقة الحالة
  const submitVerification = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!session) {
      onRequireLogin();
      return;
    }
    setSubmitError(null);
    if (!photoDataUrl) {
      setSubmitError("اختر صورة الوجه أولاً");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/identity/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          photoDataUrl,
          notes: notes.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setSubmitError(json?.error ?? "تعذّر تقديم الطلب — حاول مجدداً");
        return;
      }
      // رسالة تتبع نتيجة الفحص الذكي (VLM) عند توفرها
      const verdict = json?.aiAnalysis?.verdict;
      const findings: string[] = Array.isArray(json?.aiAnalysis?.findings)
        ? json.aiAnalysis.findings
        : [];
      if (verdict === "pass") {
        setFlash(
          "اجتازت صورتك الفحص الذكي — دخلت قائمة التصويت المجتمعي مباشرة"
        );
      } else if (verdict === "fail") {
        setSubmitError(
          `لم تجتز صورتك الفحص الذكي${findings.length ? ": " + findings.join(" · ") : ""} — حسّن الصورة وأعد التقديم`
        );
      } else {
        setFlash("تم استلام طلب التوثيق — قيد المراجعة");
      }
      setPhotoDataUrl(null);
      setNotes("");
      load();
      onTrustChanged();
    } catch {
      setSubmitError("تعذّر الاتصال بالخادم");
    } finally {
      setSubmitting(false);
      setTimeout(() => setFlash(null), 3000);
    }
  };

  // التحيين: سحب طلب التوثيق الجاري → إعادة التقديم بوثائق محسّنة
  const withdrawVerification = async () => {
    setWithdrawing(true);
    try {
      const res = await fetch("/api/identity/submit", { method: "DELETE" });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error ?? "تعذّر سحب الطلب");
        return;
      }
      setFlash("سُحب الطلب — يمكنك إعادة التقديم بصورة محسّنة الآن");
      setTimeout(() => setFlash(null), 4000);
      load();
      onTrustChanged();
    } catch {
      setError("تعذّر الاتصال بالخادم");
    } finally {
      setWithdrawing(false);
    }
  };

  const ver = data?.verification;
  const verMeta = ver ? VERIF_STATUS[ver.status] ?? { label: ver.status, tone: "text-white/60" } : null;
  // النموذج متاح حين لا يوجد طلب جارٍ (أو كان الأخير مرفوضاً — إعادة تقديم)
  const canSubmit =
    !!session &&
    (!ver || ver.status === "rejected" || ver.status === "ai_rejected");

  return (
    <section aria-label="الهوية والتزكية" className="w-full max-w-4xl space-y-6">
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10">
            <Fingerprint className="h-5 w-5 text-sovereign-gold" />
          </div>
          <div>
            <h2 className="text-lg font-black tracking-tight text-white">الهوية والتزكية</h2>
            <p className="text-[11px] font-bold text-white/40">
              درع الهوية، التزكيات الاجتماعية، وتصويت التوثيق
            </p>
          </div>
        </div>
        <SovereignButton variant="ghost" size="sm" onClick={load} aria-label="تحديث الهوية">
          <RefreshCw className="h-4 w-4" />
          تحديث
        </SovereignButton>
      </header>

      {error && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{error}</p>
        </div>
      )}

      {flash && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10 p-3"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-sovereign-gold" />
          <p className="text-[11px] font-bold text-sovereign-gold">{flash}</p>
        </div>
      )}

      {/* ── حالة التوثيق ── */}
      {loading ? (
        <Skeleton className="h-44 rounded-[32px] bg-white/5" />
      ) : (
        <GlassPanel variant="obsidian" gradientBorder className="rounded-[32px] p-6">
          {!session ? (
            <div className="flex flex-col items-center gap-4 py-6 text-center">
              <IdentityShield status="unverified" showLabel={false} />
              <p className="max-w-md text-xs leading-relaxed text-white/50">
                سجّل دخولك لمتابعة مسار توثيق هويتك السيادية — تحليل ذكي للوجه ثم
                تصويت مجتمعي من خمسة موثّقين يمنحك ختم Elite ودرجات ثقة أعلى.
              </p>
              <SovereignButton variant="secondary" size="sm" onClick={onRequireLogin}>
                تسجيل الدخول
              </SovereignButton>
            </div>
          ) : (
            <div className="flex flex-col gap-6">
              <div className="flex flex-col items-center gap-3 text-center sm:flex-row sm:text-right">
                <IdentityShield
                  status={
                    data?.me?.isVerified
                      ? "verified"
                      : ver
                        ? "pending"
                        : "unverified"
                  }
                  trustScore={data?.me?.trustScore ?? 0}
                  showLabel={false}
                />
                <div className="space-y-1">
                  <h3 className="text-base font-black text-white">
                    {data?.me?.username || data?.me?.firstName || "عضو سيادي"}
                  </h3>
                  <p className="text-[11px] font-bold text-white/40">
                    درجة الثقة الحالية:{" "}
                    <span className="text-sovereign-gold">
                      {data?.me?.trustScore ?? 0}/100
                    </span>
                  </p>
                  {ver && verMeta && (
                    <p className={cn("text-[11px] font-black", verMeta.tone)}>
                      التوثيق: {verMeta.label}
                    </p>
                  )}
                </div>
              </div>

              {ver && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-[11px] font-bold">
                    <span className="text-white/50">تقدّم التصويت المجتمعي</span>
                    <span className="text-sovereign-gold">
                      {ver.approvalCount} / {ver.requiredApprovals} موثّق
                    </span>
                  </div>
                  <div
                    className="h-2.5 overflow-hidden rounded-full bg-white/10"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={ver.requiredApprovals}
                    aria-valuenow={ver.approvalCount}
                  >
                    <div
                      className="h-full rounded-full bg-gradient-to-l from-sovereign-gold to-amber-200"
                      style={{
                        width: `${Math.min(100, (ver.approvalCount / ver.requiredApprovals) * 100)}%`,
                      }}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-center">
                    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                      <p className="text-[9px] font-black uppercase tracking-[0.2em] text-white/35">
                        نقاط الذكاء الاصطناعي
                      </p>
                      <p className="text-lg font-black text-sovereign-gold">
                        {ver.aiScore}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                      <p className="text-[9px] font-black uppercase tracking-[0.2em] text-white/35">
                        التوثيق الثنائي (2FA)
                      </p>
                      <p
                        className={cn(
                          "text-lg font-black",
                          data?.me?.is2FaEnabled ? "text-green-400" : "text-white/40"
                        )}
                      >
                        {data?.me?.is2FaEnabled ? "مفعّل" : "غير مفعّل"}
                      </p>
                    </div>
                  </div>

                  {ver && (
                    <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                      <p className="text-[10px] font-bold text-white/40">
                        التحيين متاح — سحب الطلب يفتح إعادة التقديم بصورة محسّنة
                      </p>
                      <SovereignButton
                        variant="ghost"
                        size="sm"
                        disabled={withdrawing}
                        onClick={withdrawVerification}
                      >
                        {withdrawing ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Undo2 className="h-4 w-4" />
                        )}
                        تحيين الطلب (سحب)
                      </SovereignButton>
                    </div>
                  )}

                  {/* ملاحظات الفحص الذكي (VLM) — درس Airbnb/HURR */}
                  {(ver.aiFindings?.length || ver.rejectionReason) && (
                    <div className="rounded-2xl border border-sovereign-gold/25 bg-sovereign-gold/[0.06] p-4">
                      <div className="flex items-center gap-2">
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-sovereign-gold" />
                        <p className="text-[10px] font-black uppercase tracking-[0.18em] text-sovereign-gold">
                          الفحص الذكي للهوية (رؤية حاسوبية)
                        </p>
                      </div>
                      <ul className="mt-2 space-y-1.5">
                        {(ver.aiFindings?.length
                          ? ver.aiFindings
                          : [String(ver.rejectionReason)]
                        ).map((f, i) => (
                          <li
                            key={i}
                            className="flex items-start gap-2 text-[11px] leading-relaxed text-white/70"
                          >
                            <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-sovereign-gold/70" />
                            {f}
                          </li>
                        ))}
                      </ul>
                      {ver.aiScore > 0 && (
                        <p className="mt-2 text-[10px] font-bold text-white/40">
                          درجة ثقة الفحص: {ver.aiScore}/100 — تُحتسب ضمن مسار
                          المراجعة ولا تُصدر حكمًا نهائيًا بذاتها
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* ── نموذج تقديم طلب التوثيق ── */}
              {canSubmit && (
                <form
                  onSubmit={submitVerification}
                  className="space-y-3 rounded-2xl border border-dashed border-white/15 p-4"
                  noValidate
                >
                  <Label className="flex items-center gap-1.5 text-[11px] font-black text-white/60">
                    <Camera className="h-3 w-3 text-sovereign-gold" />
                    تقديم طلب توثيق الهوية
                  </Label>
                  <p className="text-[10px] leading-relaxed text-white/40">
                    {ver
                      ? "طلبك السابق رُفض — يمكنك إعادة التقديم بصورة أوضح."
                      : "ارفع صورة واضحة لوجهك. تُفحص الصورة فورًا بالرؤية الحاسوبية (فحص ذكي للجودة دون قراءة بيانات الهوية) — الاجتياز يدخلك التصويت المجتمعي مباشرة."}
                  </p>
                  <div className="rounded-2xl border border-sovereign-gold/25 bg-sovereign-gold/[0.06] p-3" aria-label="مجال الرفع">
                    <p className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.18em] text-sovereign-gold">
                      <Sparkles className="h-3 w-3" />
                      مجال الرفع
                    </p>
                    <p className="mt-1.5 text-[10px] leading-relaxed text-white/60">
                      JPG / PNG / WebP / GIF — صورة واحدة، 5 ميجابايت كحد أقصى —
                      SVG و PDF محجوبان (خطر سكربتات مخزّنة) — والتحيين متاح: اسحب
                      الطلب الجاري وأعد التقديم في أي وقت (بعد التوثيق النهائي لا
                      يلزم التحيين).
                    </p>
                  </div>
                  <Input
                    type="file"
                    accept="image/*"
                    aria-label="اختيار صورة الوجه"
                    onChange={onPickPhoto}
                    className="h-11 rounded-2xl border-white/10 bg-white/5 text-xs text-white/70 file:ms-3 file:rounded-full file:border-0 file:bg-sovereign-gold/15 file:px-3 file:py-1 file:text-[10px] file:font-bold file:text-sovereign-gold"
                  />
                  {photoDataUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={photoDataUrl}
                      alt="معاينة صورة الوجه المرفوعة"
                      className="h-24 w-24 rounded-2xl border border-white/10 object-cover"
                    />
                  )}
                  <Textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={2}
                    maxLength={500}
                    placeholder="ملاحظات لفريق المراجعة (اختياري)"
                    className="rounded-2xl border-white/10 bg-white/5 text-right text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
                  />
                  {submitError && (
                    <div
                      role="alert"
                      className="flex items-center gap-2 rounded-2xl border border-red-500/30 bg-red-500/10 p-3"
                    >
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
                      <p className="text-[11px] font-bold text-red-300">
                        {submitError}
                      </p>
                    </div>
                  )}
                  <SovereignButton
                    type="submit"
                    variant="primary"
                    size="sm"
                    disabled={submitting || !photoDataUrl}
                    isLoading={submitting}
                  >
                    <ShieldCheck className="h-4 w-4" />
                    تقديم طلب التوثيق
                  </SovereignButton>
                </form>
              )}
            </div>
          )}
        </GlassPanel>
      )}

      {/* ── قائمة التصويت المجتمعي ── */}
      {!loading && data && data.communityQueue.length > 0 && (
        <div className="space-y-4">
          <h3 className="flex items-center gap-2 text-sm font-black text-white/80">
            <Vote className="h-4 w-4 text-sovereign-gold" />
            طلبات توثيق بانتظار أصوات الموثّقين
          </h3>
          <div className="space-y-3">
            {data.communityQueue.map((q) => (
              <article
                key={q.id}
                className="flex flex-col gap-3 rounded-[24px] border border-white/10 bg-white/[0.03] p-5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <p className="text-sm font-black text-white">{q.applicantName}</p>
                  <p className="text-[11px] font-bold text-white/40">
                    ذكاء اصطناعي: <span className="text-sovereign-gold">{q.aiScore}</span> ·{" "}
                    أصوات: {q.approvalCount}/{q.requiredApprovals}
                  </p>
                </div>
                {session && data.me?.isVerified ? (
                  <div className="flex gap-2">
                    <SovereignButton
                      variant="secondary"
                      size="sm"
                      disabled={busyVote === q.id}
                      onClick={() => vote(q.id, "approve")}
                    >
                      {busyVote === q.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <BadgeCheck className="h-4 w-4" />
                      )}
                      موافقة
                    </SovereignButton>
                    <SovereignButton
                      variant="ghost"
                      size="sm"
                      disabled={busyVote === q.id}
                      onClick={() => vote(q.id, "reject")}
                      aria-label="رفض الطلب"
                    >
                      رفض
                    </SovereignButton>
                  </div>
                ) : (
                  <span className="rounded-full bg-white/5 px-3 py-1 text-[10px] font-bold text-white/35">
                    التصويت للموثّقين فقط
                  </span>
                )}
              </article>
            ))}
          </div>
        </div>
      )}

      {/* ── مجتمع التزكية ── */}
      {!loading && data && (
        <div className="space-y-4">
          <h3 className="flex items-center gap-2 text-sm font-black text-white/80">
            <Users className="h-4 w-4 text-sovereign-gold" />
            مجتمع التزكية — وكّد من تثق به
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {data.members
              .filter((m) => m.id !== data.me?.id)
              .map((m) => (
                <article
                  key={m.id}
                  className="flex items-center justify-between gap-3 rounded-[24px] border border-white/10 bg-white/[0.03] p-4"
                >
                  <div className="space-y-1">
                    <p className="flex items-center gap-1.5 text-sm font-black text-white">
                      {m.name}
                      {m.isVerified && (
                        <BadgeCheck className="h-3.5 w-3.5 text-sovereign-gold" />
                      )}
                    </p>
                    <p className="text-[10px] font-bold text-white/40">
                      ثقة {m.trustScore}/100 ·{" "}
                      {ROLE_LABELS_AR[m.role] ?? m.role}
                    </p>
                  </div>
                  <SovereignButton
                    variant={m.vouchedByMe ? "ghost" : "primary"}
                    size="sm"
                    disabled={m.vouchedByMe || busyId === m.id || !session}
                    onClick={() => vouch(m.id)}
                  >
                    {busyId === m.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-4 w-4" />
                    )}
                    {m.vouchedByMe ? "موكّد" : "وكّد"}
                  </SovereignButton>
                </article>
              ))}
          </div>
        </div>
      )}
    </section>
  );
}
