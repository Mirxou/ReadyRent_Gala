"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  CalendarDays,
  PackageOpen,
  RefreshCw,
  ShieldCheck,
  AlertCircle,
  Clock,
  CreditCard,
  Ban,
  CheckCircle2,
  Star,
  FileText,
  Loader2,
  XCircle,
  Undo2,
  Plus,
  Repeat,
  ShieldAlert,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { cn } from "@/lib/utils";
import { apiGet, apiSend } from "@/lib/api-client";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import type { BookingItem, SessionUser } from "./types";
import { formatDZD } from "@/lib/dzd";
import { CONTRACT_STATUS_LABELS_AR as CONTRACT_STATUS_LABELS, ESCROW_LABELS_AR as ESCROW_LABELS, BOOKING_STATUS_LABELS_AR as STATUS_LABELS } from "@/lib/status-labels";

interface BookingsViewProps {
  refreshKey: number;
  user: SessionUser;
  onGoContracts: () => void;
  onBalanceChange: (balance: number) => void;
  onRequireRefresh: () => void;
}

/* ── H4 (Phase H): مطالبات التأمين — صف قائمة مطالباتي ── */
interface ClaimRow {
  id: string;
  bookingId: string;
  status: string;
  statusAr: string;
  reasonAr: string;
  claimedAmount: number;
  approvedAmount: number | null;
  adminNote: string | null;
  createdAt: string;
  evidenceCount: number;
  productName?: string | null;
  productImage?: string | null;
}

const claimStatusStyle: Record<string, string> = {
  submitted: "border-amber-400/30 bg-amber-400/10 text-amber-300",
  under_review: "border-amber-400/40 bg-amber-400/15 text-amber-200",
  approved: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
  rejected: "border-red-400/30 bg-red-400/10 text-red-300",
  paid: "border-emerald-400/40 bg-emerald-400/15 text-emerald-200",
};

const CLAIM_REASONS_AR = [
  { value: "damage", label: "تلف المنتج" },
  { value: "loss", label: "فقدان المنتج" },
  { value: "theft", label: "سرقة" },
  { value: "other", label: "أخرى" },
];

/** حمولة إجراءات الحجز (pay/cancel/release/renew) — الحقول المستهلكة في الرسائل فقط */
interface BookingActionPayload {
  charge: number;
  refundAmount: number;
  refundPercent: number;
  depositReturned: number;
  payment?: { ok?: boolean; walletBalance?: number } | null;
}

const statusStyle: Record<string, string> = {
  pending: "border-amber-400/30 bg-amber-400/10 text-amber-300",
  confirmed: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
  active: "border-sovereign-gold/40 bg-sovereign-gold/10 text-sovereign-gold",
  completed: "border-white/20 bg-white/5 text-white/60",
  cancelled: "border-red-400/30 bg-red-400/10 text-red-300",
};

/** رحلة الحجز — شريط المراحل (نفس آلة حالات القديم). */
function StatusSteps({ status }: { status: string }) {
  const steps = ["pending", "confirmed", "active", "completed"];
  const idx = steps.indexOf(status);
  return (
    <ol className="flex items-center gap-1" aria-label="مراحل الحجز">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-1">
          <span
            className={cn(
              "h-1.5 w-6 rounded-full",
              status === "cancelled"
                ? "bg-red-400/40"
                : i <= idx
                  ? "bg-sovereign-gold"
                  : "bg-white/15"
            )}
          />
        </li>
      ))}
    </ol>
  );
}

export function BookingsView({
  refreshKey,
  user,
  onGoContracts,
  onBalanceChange,
  onRequireRefresh,
}: BookingsViewProps) {
  const [items, setItems] = useState<BookingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // ── تبويب فرعي: الحجوزات ⇄ المرتجعات (جسر القديم /returns) ──
  const [mode, setMode] = useState<"bookings" | "returns">("bookings");

  // ── H4 (Phase H): مطالبات التأمين — الشارة + زر التقديم ──
  const [claims, setClaims] = useState<ClaimRow[]>([]);
  const [claimFor, setClaimFor] = useState<BookingItem | null>(null);

  // حوارات الإجراءات
  const [payFor, setPayFor] = useState<BookingItem | null>(null);
  const [cancelFor, setCancelFor] = useState<BookingItem | null>(null);
  const [releaseFor, setReleaseFor] = useState<BookingItem | null>(null);
  const [reviewFor, setReviewFor] = useState<BookingItem | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);

  // نفس نمط الكتالوج المُثبت: إلغاء الطلب السابق — آخر استجابة فقط تكتب
  // الحالة، فلا سباقات عند تسارع مفتاح التحديث أو تبديل التبويب الفرعي
  const load = useCallback(() => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    apiGet<{ bookings?: BookingItem[] }>("/api/bookings", { signal: ac.signal }).then((r) => {
      if (ac.signal.aborted) return;
      if (r.ok) {
        setItems(r.data?.bookings ?? []);
        setError(null);
      } else {
        setError(r.error);
      }
    }).finally(() => {
      if (!ac.signal.aborted) setLoading(false);
    });
  }, []);

  useEffect(() => {
    load();
    return () => abortRef.current?.abort();
  }, [load, refreshKey]);

  // H4 (Phase H): مطالباتي — تُحمَّل مع نفس مفتاح التحديث العام؛ فشلها
  // لا يسدّ الحجوزات (تحميلها تعزيز للشارات/الزر فقط)
  const claimsAbortRef = useRef<AbortController | null>(null);
  const loadClaims = useCallback(() => {
    claimsAbortRef.current?.abort();
    const ac = new AbortController();
    claimsAbortRef.current = ac;
    apiGet<{ claims?: ClaimRow[] }>("/api/insurance/claims", { signal: ac.signal })
      .then((r) => {
        if (!ac.signal.aborted && r.ok) {
          setClaims(Array.isArray(r.data?.claims) ? r.data.claims : []);
        }
      })
      .catch(() => null);
  }, []);

  useEffect(() => {
    loadClaims();
    return () => claimsAbortRef.current?.abort();
  }, [loadClaims, refreshKey]);

  // H4: خريطة المطالبات — شارة الحالة + شرط الزر (مطالبة نشطة تسدّ الزر)
  const claimForBooking = useCallback(
    (bid: string) => claims.find((c) => c.bookingId === bid),
    [claims]
  );
  const hasActiveClaim = useCallback(
    (bid: string) => {
      const c = claimForBooking(bid);
      return !!c && ["submitted", "under_review", "approved"].includes(c.status);
    },
    [claimForBooking]
  );

  /** مزامنة رصيد المحفظة في الترويسة بعد أي إجراء مالي. */
  const syncBalance = useCallback(async () => {
    const r = await apiGet<{ walletBalance?: number }>("/api/wallet");
    if (r.ok && typeof r.data?.walletBalance === "number") {
      onBalanceChange(r.data.walletBalance);
    }
  }, [onBalanceChange]);

  const afterAction = useCallback(() => {
    load();
    syncBalance();
    onRequireRefresh();
  }, [load, syncBalance, onRequireRefresh]);

  const call = useCallback(
    async (
      url: string,
      method: "POST" | "PATCH" | "PUT" | "DELETE",
      body?: unknown
    ): Promise<BookingActionPayload | null> => {
      setActionError(null);
      const r = await apiSend<BookingActionPayload>(url, method, body);
      if (!r.ok) {
        setActionError(r.error);
        return null;
      }
      return r.data;
    },
    []
  );

  // ── السداد من المحفظة ──
  const doPay = async (b: BookingItem) => {
    setBusyId(b.id);
    const data = await call(`/api/bookings/${b.id}/pay`, "POST");
    if (data) {
      setPayFor(null);
      setFlash(
        `تم تأكيد الحجز واحتجاز ${formatDZD(data.charge)} في الضمان — مسودة العقد جاهزة للتوقيع.`
      );
      afterAction();
    }
    setBusyId(null);
  };

  // ── الإلغاء بسياسة الاسترداد ──
  const doCancel = async (b: BookingItem) => {
    setBusyId(b.id);
    const data = await call(`/api/bookings/${b.id}/cancel`, "POST", { reason: "إلغاء من الزبون" });
    if (data) {
      setCancelFor(null);
      setFlash(
        data.refundAmount > 0
          ? `تم الإلغاء واسترداد ${formatDZD(data.refundAmount)} إلى محفظتك (كراء ${data.refundPercent}% + الوديعة).`
          : "تم إلغاء الحجز — لم يكن هناك مبلغ مدفوع."
      );
      afterAction();
    }
    setBusyId(null);
  };

  // ── تأكيد الاستلام وتحرير الضمان (مادة 17) ──
  const doRelease = async (b: BookingItem) => {
    setBusyId(b.id);
    const data = await call(`/api/bookings/${b.id}/release-escrow`, "POST");
    if (data) {
      setReleaseFor(null);
      setFlash(
        `تم تحرير الضمان — أُعيدت وديعتك (${formatDZD(data.depositReturned)}) إلى المحفظة والعقد مُبرم.`
      );
      afterAction();
    }
    setBusyId(null);
  };

  // ── تقييم بعد الإيجار ──
  const doReview = async (b: BookingItem) => {
    setBusyId(b.id);
    const data = await call("/api/reviews", "POST", {
      bookingId: b.id,
      rating,
      comment: comment || null,
    });
    if (data) {
      setReviewFor(null);
      setComment("");
      setRating(5);
      setFlash("شكراً لتقييمك — سيظهر على صفحة المنتج بعد الاعتماد.");
      afterAction();
    }
    setBusyId(null);
  };

  // ── تجديد دورة الكراء المتكرر (درس PayRent) — POST /api/bookings/[id]/renew ──
  const doRenew = async (b: BookingItem) => {
    setBusyId(b.id);
    setActionError(null);
    const data = await call(`/api/bookings/${b.id}/renew`, "POST", { chargeNow: true });
    if (data) {
      if (data.payment && data.payment.ok) {
        setFlash("دورة جديدة أُنشئت وسُددت من المحفظة");
        if (typeof data.payment.walletBalance === "number") {
          onBalanceChange(data.payment.walletBalance);
        }
      } else {
        setFlash("دورة جديدة بانتظار السداد — عبّئ المحفظة ثم اسدد");
      }
      load();
      onRequireRefresh();
    }
    setBusyId(null);
  };

  return (
    <section aria-label="حجوزاتي" className="w-full max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-3 text-lg font-black text-white">
          <CalendarDays className="h-5 w-5 text-sovereign-gold" />
          {mode === "bookings" ? "حجوزاتي" : "مرتجعاتي"}
          {mode === "bookings" && (
            <span className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-white/60">
              {items.length}
            </span>
          )}
        </h2>
        <div className="flex items-center gap-2">
          <div
            role="tablist"
            aria-label="أقسام حجوزاتي"
            className="flex rounded-full border border-white/10 bg-white/[0.03] p-1"
          >
            <button
              role="tab"
              aria-selected={mode === "bookings"}
              onClick={() => setMode("bookings")}
              className={cn(
                "flex min-h-9 items-center gap-1.5 rounded-full px-4 text-[11px] font-black transition",
                mode === "bookings"
                  ? "bg-sovereign-gold/15 text-sovereign-gold"
                  : "text-white/45 hover:text-white/80"
              )}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              الحجوزات
            </button>
            <button
              role="tab"
              aria-selected={mode === "returns"}
              onClick={() => setMode("returns")}
              className={cn(
                "flex min-h-9 items-center gap-1.5 rounded-full px-4 text-[11px] font-black transition",
                mode === "returns"
                  ? "bg-sovereign-gold/15 text-sovereign-gold"
                  : "text-white/45 hover:text-white/80"
              )}
            >
              <Undo2 className="h-3.5 w-3.5" />
              المرتجعات
            </button>
          </div>
          <button
            onClick={() => {
              setLoading(true);
              load();
            }}
            aria-label="تحديث الحجوزات"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 text-white/50 transition hover:border-sovereign-gold/40 hover:text-sovereign-gold"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {flash && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-[24px] border border-emerald-500/30 bg-emerald-500/10 p-4"
        >
          <p className="text-xs font-bold leading-relaxed text-emerald-300">{flash}</p>
          <button
            onClick={() => setFlash(null)}
            aria-label="إغلاق الرسالة"
            className="shrink-0 text-emerald-300/60 hover:text-emerald-200"
          >
            <XCircle className="h-4 w-4" />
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

      {mode === "returns" && (
        <ReturnsSection
          bookings={items}
          bookingsLoading={loading}
          onFlash={setFlash}
        />
      )}

      {mode === "bookings" && loading && items.length === 0 && (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-32 w-full rounded-[24px] bg-white/10" />
          ))}
        </div>
      )}

      {mode === "bookings" && error && (
        <div className="flex items-center gap-3 rounded-[24px] border border-red-500/30 bg-red-500/10 p-6">
          <AlertCircle className="h-5 w-5 text-red-400" />
          <p className="text-sm font-bold text-red-300">{error}</p>
        </div>
      )}

      {mode === "bookings" && !loading && !error && items.length === 0 && (
        <div className="flex flex-col items-center gap-3 rounded-[28px] border border-white/10 bg-white/[0.02] p-12 text-center">
          <PackageOpen className="h-10 w-10 text-sovereign-gold/50" />
          <p className="text-sm font-bold text-white/60">لا توجد حجوزات بعد</p>
          <p className="text-xs text-white/40">
            تصفّح الكتالوج واحجز أول قطعة — الكراء + الوديعة يُحتجزان في ضمان المنصة
          </p>
        </div>
      )}

      {mode === "bookings" && items.length > 0 && (
        <ul className="space-y-3">
          {items.map((b) => (
            <li
              key={b.id}
              className="flex flex-col gap-4 rounded-[24px] border border-white/10 bg-sovereign-obsidian/60 p-4 transition hover:border-sovereign-gold/30"
            >
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                {/* صورة المنتج */}
                <div className="h-20 w-20 shrink-0 overflow-hidden rounded-2xl bg-white/5">
                  {b.productImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={b.productImage}
                      alt={b.productName ?? "منتج"}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center">
                      <PackageOpen className="h-6 w-6 text-white/20" />
                    </div>
                  )}
                </div>

                {/* معلومات الحجز */}
                <div className="flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-black text-white">{b.productName ?? "منتج"}</p>
                    {b.status !== "cancelled" && <StatusSteps status={b.status} />}
                  </div>
                  <p dir="ltr" className="flex items-center gap-1.5 text-[11px] font-bold text-white/45">
                    <Clock className="h-3 w-3" />
                    {b.startDate ?? "—"} ← {b.endDate ?? "—"}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <span
                      className={cn(
                        "rounded-full border px-3 py-0.5 text-[10px] font-black",
                        statusStyle[b.status] ?? "border-white/20 bg-white/5 text-white/60"
                      )}
                    >
                      {STATUS_LABELS[b.status] ?? b.status}
                    </span>
                    <span className="flex items-center gap-1 rounded-full border border-white/15 bg-white/5 px-3 py-0.5 text-[10px] font-black text-white/55">
                      <ShieldCheck className="h-3 w-3 text-sovereign-gold/70" />
                      {ESCROW_LABELS[b.escrowStatus] ?? b.escrowStatus}
                    </span>
                    {b.contract && (
                      <span className="flex items-center gap-1 rounded-full border border-white/15 bg-white/5 px-3 py-0.5 text-[10px] font-black text-white/55">
                        <FileText className="h-3 w-3 text-sovereign-gold/70" />
                        {CONTRACT_STATUS_LABELS[b.contract.status] ?? b.contract.status}
                      </span>
                    )}
                    {/* H4: التأمين + حالة المطالبة — سجل التغطية مرئي دائماً */}
                    {b.hasInsurance && (
                      <span className="flex items-center gap-1 rounded-full border border-sovereign-gold/40 bg-sovereign-gold/10 px-3 py-0.5 text-[10px] font-black text-sovereign-gold">
                        <ShieldCheck className="h-3 w-3" />
                        مؤمَّن
                      </span>
                    )}
                    {claimForBooking(b.id) && (
                      <span
                        className={cn(
                          "flex items-center gap-1 rounded-full border px-3 py-0.5 text-[10px] font-black",
                          claimStatusStyle[claimForBooking(b.id)!.status] ??
                            "border-white/20 bg-white/5 text-white/60"
                        )}
                      >
                        <ShieldAlert className="h-3 w-3" />
                        مطالبة: {claimForBooking(b.id)!.statusAr}
                        {claimForBooking(b.id)!.approvedAmount
                          ? ` · ${formatDZD(claimForBooking(b.id)!.approvedAmount!)}`
                          : ""}
                      </span>
                    )}
                    {/* الكراء المتكرر — شارة ذهبية (درس PayRent) */}
                    {b.recurrence && b.recurrence !== "none" && (
                      <span className="flex items-center gap-1 rounded-full border border-sovereign-gold/40 bg-sovereign-gold/10 px-3 py-0.5 text-[10px] font-black text-sovereign-gold">
                        <Repeat className="h-3 w-3" />
                        كراء متكرر{" "}
                        {b.recurrence === "weekly" ? "أسبوعي" : "شهري"}
                        {b.renewalsLeft ? ` · ${b.renewalsLeft} دورات متبقية` : ""}
                        {b.autoRenew ? " · تجديد تلقائي" : ""}
                      </span>
                    )}
                    {/* دورة من سلسلة تجديد — سلسلة الأب/الابن مرئية */}
                    {b.parentBookingId && (
                      <span className="rounded-full border border-white/15 bg-white/5 px-3 py-0.5 text-[10px] font-black text-white/45">
                        دورة متجددة
                      </span>
                    )}
                    {b.size && (
                      <span className="rounded-full border border-white/10 px-3 py-0.5 text-[10px] font-bold text-white/50">
                        مقاس {b.size}
                      </span>
                    )}
                  </div>
                  {b.depositAmount > 0 && b.status !== "cancelled" && (
                    <p className="text-[10px] text-white/35">
                      مدفوع {formatDZD(b.paidAmount)} = كراء {formatDZD(b.totalPrice)} + وديعة{" "}
                      {formatDZD(b.depositAmount)} (تُسترد عند سلامة الإرجاع)
                    </p>
                  )}
                </div>

                {/* الإجمالي */}
                <div className="text-left sm:text-center">
                  <span className="block text-[9px] font-black uppercase tracking-[0.15em] text-white/35">
                    الكراء
                  </span>
                  <span className="text-base font-black text-sovereign-gold">
                    {formatDZD(b.totalPrice)}
                  </span>
                </div>
              </div>

              {/* ── شريط إجراءات دورة الحياة (منطق القديم) ── */}
              <div className="flex flex-wrap items-center gap-2 border-t border-white/5 pt-3">
                {b.status === "pending" && b.escrowStatus === "none" && (
                  <SovereignButton
                    variant="primary"
                    size="sm"
                    disabled={busyId === b.id}
                    onClick={() => {
                      setActionError(null);
                      setPayFor(b);
                    }}
                  >
                    {busyId === b.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CreditCard className="h-4 w-4" />
                    )}
                    السداد الآن — {formatDZD(b.totalPrice + Math.max(0, b.depositAmount))}
                  </SovereignButton>
                )}
                {b.status === "confirmed" && (
                  <SovereignButton
                    variant="primary"
                    size="sm"
                    disabled={busyId === b.id}
                    onClick={async () => {
                      setBusyId(b.id);
                      const data = await call(`/api/bookings/${b.id}/status`, "PATCH", {
                        status: "active",
                      });
                      if (data) {
                        setFlash("تم بدء الإيجار — استلم المنتج من المؤجر.");
                        afterAction();
                      }
                      setBusyId(null);
                    }}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    بدء الإيجار (استلام)
                  </SovereignButton>
                )}
                {b.status === "active" && (
                  <SovereignButton
                    variant="primary"
                    size="sm"
                    disabled={busyId === b.id}
                    onClick={() => {
                      setActionError(null);
                      setReleaseFor(b);
                    }}
                  >
                    <ShieldCheck className="h-4 w-4" />
                    تأكيد الاستلام وتحرير الضمان
                  </SovereignButton>
                )}
                {b.status === "completed" && !b.hasReviewed && (
                  <SovereignButton
                    variant="secondary"
                    size="sm"
                    disabled={busyId === b.id}
                    onClick={() => {
                      setActionError(null);
                      setReviewFor(b);
                    }}
                  >
                    <Star className="h-4 w-4" />
                    قيّم المنتج
                  </SovereignButton>
                )}
                {/* ── تجديد دورة الكراء المتكرر (درس PayRent) ── */}
                {b.recurrence &&
                  b.recurrence !== "none" &&
                  (b.renewalsLeft ?? 0) > 0 &&
                  !b.hasRenewalChild &&
                  ["confirmed", "active", "completed"].includes(b.status) && (
                    <SovereignButton
                      variant="secondary"
                      size="sm"
                      disabled={busyId === b.id}
                      onClick={() => {
                        setActionError(null);
                        void doRenew(b);
                      }}
                    >
                      {busyId === b.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Repeat className="h-4 w-4" />
                      )}
                      جدّد الدورة التالية
                    </SovereignButton>
                  )}
                {/* ── H4: مطالبة التأمين — للحوائز المؤمّنة بلا مطالبة نشطة ── */}
                {b.hasInsurance && !hasActiveClaim(b.id) && (
                  <button
                    onClick={() => {
                      setActionError(null);
                      setClaimFor(b);
                    }}
                    className="flex min-h-11 items-center gap-2 rounded-full border border-sovereign-gold/40 px-5 text-xs font-black text-sovereign-gold transition hover:bg-sovereign-gold/10"
                  >
                    <ShieldAlert className="h-4 w-4" />
                    تقديم مطالبة تأمين
                  </button>
                )}
                {b.contract && (
                  <button
                    onClick={onGoContracts}
                    className="flex min-h-11 items-center gap-2 rounded-full border border-white/15 px-5 text-xs font-black text-white/60 transition hover:border-sovereign-gold/40 hover:text-sovereign-gold"
                  >
                    <FileText className="h-4 w-4" />
                    {b.contract.status === "draft" ? "توقيع العقد" : "عرض العقد"}
                  </button>
                )}
                {b.canCancel && (
                  <button
                    disabled={busyId === b.id}
                    onClick={() => {
                      setActionError(null);
                      setCancelFor(b);
                    }}
                    className="flex min-h-11 items-center gap-2 rounded-full border border-red-400/30 px-5 text-xs font-black text-red-300 transition hover:bg-red-500/10"
                  >
                    <Ban className="h-4 w-4" />
                    إلغاء {b.refundPercent > 0 && `(${b.refundPercent}% كراء + الوديعة)`}
                  </button>
                )}
                {b.status === "completed" && b.hasReviewed && (
                  <span className="flex items-center gap-1 text-[10px] font-bold text-white/35">
                    <Star className="h-3 w-3 fill-sovereign-gold/60 text-sovereign-gold/60" />
                    قيّمت هذا الإيجار
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* ═══ حوار السداد ═══ */}
      {payFor && (
        <ConfirmShell
          title={`سداد حجز «${payFor.productName ?? "منتج"}»`}
          onClose={() => setPayFor(null)}
        >
          <div className="space-y-2 text-xs font-bold text-white/60">
            <Row label="الكراء" value={formatDZD(payFor.totalPrice)} />
            <Row
              label="وديعة العناية (تُسترد)"
              value={formatDZD(Math.max(0, payFor.depositAmount))}
            />
            <div className="border-t border-white/5 pt-2">
              <Row
                label="الإجمالي المحتجز في الضمان"
                value={formatDZD(payFor.totalPrice + Math.max(0, payFor.depositAmount))}
                strong
              />
            </div>
            <Row label="رصيد محفظتك" value={formatDZD(user.walletBalance)} />
          </div>
          {user.walletBalance < payFor.totalPrice + Math.max(0, payFor.depositAmount) && (
            <div
              role="alert"
              className="mt-3 flex items-center gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
              <p className="text-[11px] font-bold text-amber-300">
                الرصيد لا يكفي — عبّئ المحفظة من تبويب «المحفظة» ثم أكمل السداد.
              </p>
            </div>
          )}
          <SovereignButton
            variant="primary"
            size="md"
            className="mt-4 w-full"
            disabled={
              busyId === payFor.id ||
              user.walletBalance < payFor.totalPrice + Math.max(0, payFor.depositAmount)
            }
            onClick={() => void doPay(payFor)}
          >
            {busyId === payFor.id ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CreditCard className="h-4 w-4" />
            )}
            ادفع واحجز الآن
          </SovereignButton>
          <p className="mt-2 text-center text-[10px] text-white/35">
            ينشأ العقد تلقائياً بعد السداد — بديل بيئة الاختبار لبوابة Chargily
          </p>
        </ConfirmShell>
      )}

      {/* ═══ حوار الإلغاء ═══ */}
      {cancelFor && (
        <ConfirmShell
          title={`إلغاء حجز «${cancelFor.productName ?? "منتج"}»`}
          onClose={() => setCancelFor(null)}
        >
          <p className="text-xs font-bold leading-relaxed text-white/60">
            سياسة الاسترداد (القديمة حرفياً): قبل البداية بـ48 ساعة = 100% من الكراء،
            بـ24-48 ساعة = 50%، أقل = 0% — والوديعة تُعاد كاملة دائماً إلى محفظتك.
          </p>
          <div className="mt-3 space-y-2 text-xs font-bold text-white/60">
            <Row label="نسبة استرداد الكراء" value={`${cancelFor.refundPercent}%`} />
            <Row
              label="استرداد الكراء"
              value={formatDZD(Math.floor((cancelFor.totalPrice * cancelFor.refundPercent) / 100))}
            />
            <Row label="إعادة الوديعة" value={formatDZD(Math.max(0, cancelFor.depositAmount))} />
          </div>
          <SovereignButton
            variant="ghost"
            size="md"
            className="mt-4 w-full !border-red-400/40 !text-red-300"
            disabled={busyId === cancelFor.id}
            onClick={() => void doCancel(cancelFor)}
          >
            {busyId === cancelFor.id ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Ban className="h-4 w-4" />
            )}
            تأكيد الإلغاء
          </SovereignButton>
        </ConfirmShell>
      )}

      {/* ═══ حوار تحرير الضمان ═══ */}
      {releaseFor && (
        <ConfirmShell
          title="تأكيد الاستلام وتحرير الضمان"
          onClose={() => setReleaseFor(null)}
        >
          <p className="text-xs font-bold leading-relaxed text-white/60">
            بإقرارك الاستلام (المادة 17 من القانون 18-05):
          </p>
          <ul className="mt-2 list-inside list-disc space-y-1 text-[11px] font-bold text-white/55">
            <li>يُحوَّل الكراء إلى المؤجر بعد عمولة المنصة</li>
            <li>تُعاد وديعتك كاملة إلى المحفظة فوراً</li>
            <li>يُبرَم العقد نهائياً ببصمة SHA-256</li>
            <li>يمكنك تقييم المنتج بعد التحرير</li>
          </ul>
          <SovereignButton
            variant="primary"
            size="md"
            className="mt-4 w-full"
            disabled={busyId === releaseFor.id}
            onClick={() => void doRelease(releaseFor)}
          >
            {busyId === releaseFor.id ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ShieldCheck className="h-4 w-4" />
            )}
            أقرّ باستلام المنتج
          </SovereignButton>
        </ConfirmShell>
      )}

      {/* ═══ حوار التقييم ═══ */}
      {reviewFor && (
        <ConfirmShell
          title={`تقييم «${reviewFor.productName ?? "المنتج"}»`}
          onClose={() => {
            setReviewFor(null);
            setComment("");
          }}
        >
          <div className="flex items-center justify-center gap-2 py-2" role="radiogroup" aria-label="التقييم من 5">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                role="radio"
                aria-checked={rating === n}
                aria-label={`${n} نجوم`}
                onClick={() => setRating(n)}
                className="flex h-12 w-12 items-center justify-center rounded-full transition hover:bg-white/5"
              >
                <Star
                  className={cn(
                    "h-7 w-7 transition",
                    n <= rating
                      ? "fill-sovereign-gold text-sovereign-gold"
                      : "text-white/25"
                  )}
                />
              </button>
            ))}
          </div>
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="شارك تجربتك مع المجتمع السيادي (اختياري)"
            rows={3}
            className="mt-2 w-full rounded-2xl border border-white/10 bg-white/5 p-3 text-xs text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
          />
          <SovereignButton
            variant="primary"
            size="md"
            className="mt-4 w-full"
            disabled={busyId === reviewFor.id}
            onClick={() => void doReview(reviewFor)}
          >
            {busyId === reviewFor.id ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Star className="h-4 w-4" />
            )}
            أرسل التقييم
          </SovereignButton>
        </ConfirmShell>
      )}

      {/* ═══ حوار مطالبة التأمين (H4) ═══ */}
      {claimFor && (
        <ClaimDialog
          booking={claimFor}
          onClose={() => setClaimFor(null)}
          onSubmitted={(msg) => {
            setClaimFor(null);
            setFlash(msg);
            loadClaims();
            onRequireRefresh();
          }}
        />
      )}
    </section>
  );
}

/* ══ المرتجعات — آخر جسر من القديم (2-c) ════════════════════════
 * المرجع القديم: /returns — نفس الأسباب والحالات وآلة «طلب نشط
 * واحد لكل حجز». يستهلك GET/POST /api/returns الموجودين مسبقاً،
 * ويقرأ الحجوزات المؤهلة من حالة هذا العرض نفسها (بلا طلب إضافي).
 * ═════════════════════════════════════════════════════════════ */
const RETURN_REASONS = [
  "تلف المنتج",
  "منتج خاطئ",
  "عدم مطابقة الوصف",
  "تأخر التسليم",
  "أخرى",
];

const returnStatusStyle: Record<string, string> = {
  pending: "border-amber-400/30 bg-amber-400/10 text-amber-300",
  approved: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
  rejected: "border-red-400/30 bg-red-400/10 text-red-300",
  completed: "border-emerald-400/40 bg-emerald-400/15 text-emerald-200",
};

interface ReturnRow {
  id: string;
  bookingId: string | null;
  bookingRef: string | null;
  productName: string | null;
  reason: string | null;
  description: string | null;
  status: string;
  statusAr: string;
  note: string | null;
  createdAt: string;
}

function ReturnsSection({
  bookings,
  bookingsLoading,
  onFlash,
}: {
  bookings: BookingItem[];
  bookingsLoading: boolean;
  onFlash: (msg: string | null) => void;
}) {
  const [returns, setReturns] = useState<ReturnRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [bookingId, setBookingId] = useState("");
  const [reason, setReason] = useState(RETURN_REASONS[0]);
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(() => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    apiGet<{ returns?: ReturnRow[] }>("/api/returns", { signal: ac.signal }).then((r) => {
      if (ac.signal.aborted) return;
      if (r.ok) {
        setReturns(Array.isArray(r.data?.returns) ? r.data.returns : []);
        setError(null);
      } else {
        setError(r.error);
      }
    }).finally(() => {
      if (!ac.signal.aborted) setLoading(false);
    });
  }, []);

  useEffect(() => {
    load();
    return () => abortRef.current?.abort();
  }, [load]);

  // الحجوزات المؤهلة للإرجاع (نفس شرط الخادم حرفياً)
  const eligible = bookings.filter((b) =>
    ["confirmed", "active", "completed"].includes(b.status)
  );

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);
    if (!bookingId) {
      setFormError("اختر الحجز الذي تريد إرجاعه");
      return;
    }
    setSubmitting(true);
    const r = await apiSend("/api/returns", "POST", {
      bookingId,
      reason,
      description: description.trim() || null,
    });
    if (!r.ok) {
      setFormError(r.error);
    } else {
      setShowForm(false);
      setBookingId("");
      setDescription("");
      onFlash("تم استلام طلب الإرجاع — سيتواصل معك فريق المنصة مع البائع.");
      load();
    }
    setSubmitting(false);
  };

  const fieldLabel =
    "text-[10px] font-black uppercase tracking-[0.15em] text-white/50";
  const fieldInput =
    "h-11 w-full rounded-2xl border border-white/10 bg-white/5 text-sm text-white focus-visible:ring-sovereign-gold";

  return (
    <div className="space-y-4">
      {/* ── الترويسة + زر طلب جديد ── */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[24px] border border-white/10 bg-white/[0.02] p-4">
        <p className="flex items-center gap-2 text-xs font-bold leading-relaxed text-white/50">
          <Undo2 className="h-4 w-4 shrink-0 text-sovereign-gold" />
          طلبات الإرجاع الخاصة بحجوزاتك — تُعالج بالتنسيق مع البائع وفريق المنصة.
        </p>
        <SovereignButton
          variant="secondary"
          size="sm"
          disabled={bookingsLoading || eligible.length === 0}
          onClick={() => {
            setFormError(null);
            setShowForm((v) => !v);
          }}
        >
          <Plus className="h-4 w-4" />
          طلب إرجاع
        </SovereignButton>
      </div>
      {!bookingsLoading && eligible.length === 0 && (
        <p className="px-1 text-[11px] font-bold leading-relaxed text-white/35">
          لا توجد حجوزات مؤهلة للإرجاع حالياً — الإرجاع متاح للحجوزات المؤكدة
          والنشطة والمكتملة فقط.
        </p>
      )}

      {/* ── نموذج طلب إرجاع جديد ── */}
      {showForm && (
        <form
          onSubmit={submit}
          noValidate
          className="space-y-4 rounded-[24px] border border-sovereign-gold/25 bg-sovereign-obsidian/60 p-5"
        >
          <div className="space-y-1.5">
            <label htmlFor="ret-booking" className={fieldLabel}>
              الحجز
            </label>
            <select
              id="ret-booking"
              value={bookingId}
              onChange={(e) => setBookingId(e.target.value)}
              className={cn(fieldInput, "appearance-none")}
              dir="rtl"
            >
              <option value="" disabled className="bg-sovereign-black">
                اختر حجزاً…
              </option>
              {eligible.map((b) => (
                <option key={b.id} value={b.id} className="bg-sovereign-black">
                  {b.productName ?? "منتج"} · {formatDZD(b.totalPrice)} ·{" "}
                  {STATUS_LABELS[b.status] ?? b.status}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="ret-reason" className={fieldLabel}>
              سبب الإرجاع
            </label>
            <select
              id="ret-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className={cn(fieldInput, "appearance-none")}
              dir="rtl"
            >
              {RETURN_REASONS.map((r) => (
                <option key={r} value={r} className="bg-sovereign-black">
                  {r}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="ret-desc" className={fieldLabel}>
              تفاصيل إضافية <span className="text-white/30">(اختياري)</span>
            </label>
            <textarea
              id="ret-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              placeholder="اشرح المشكلة لنعالجها أسرع…"
              className="w-full rounded-2xl border border-white/10 bg-white/5 p-3 text-xs text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
            />
          </div>

          {formError && (
            <p
              role="alert"
              className="rounded-2xl border border-red-500/30 bg-red-500/10 p-3 text-[11px] font-bold text-red-300"
            >
              {formError}
            </p>
          )}

          <SovereignButton
            type="submit"
            variant="primary"
            size="sm"
            disabled={submitting}
            className="w-full"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Undo2 className="h-4 w-4" />
            )}
            إرسال طلب الإرجاع
          </SovereignButton>
        </form>
      )}

      {/* ── قائمة المرتجعات ── */}
      {loading && returns.length === 0 && (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full rounded-[24px] bg-white/10" />
          ))}
        </div>
      )}

      {error && !loading && (
        <div className="flex items-center gap-3 rounded-[24px] border border-red-500/30 bg-red-500/10 p-6">
          <AlertCircle className="h-5 w-5 text-red-400" />
          <p className="text-sm font-bold text-red-300">{error}</p>
        </div>
      )}

      {!loading && !error && returns.length === 0 && !showForm && (
        <div className="flex flex-col items-center gap-3 rounded-[28px] border border-white/10 bg-white/[0.02] p-12 text-center">
          <Undo2 className="h-10 w-10 text-sovereign-gold/50" />
          <p className="text-sm font-bold text-white/60">لا توجد طلبات إرجاع</p>
          <p className="text-xs leading-relaxed text-white/40">
            إن واجهت مشكلة في منتج مستأجَر (تلف أو عدم مطابقة) افتح طلب إرجاع
            وسنتولى الباقي بالتنسيق مع البائع.
          </p>
        </div>
      )}

      {returns.length > 0 && (
        <ul className="space-y-3">
          {returns.map((r) => (
            <li
              key={r.id}
              className="space-y-2 rounded-[24px] border border-white/10 bg-sovereign-obsidian/60 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-black text-white">
                  {r.productName ?? "منتج"}
                </p>
                <span
                  className={cn(
                    "rounded-full border px-3 py-0.5 text-[10px] font-black",
                    returnStatusStyle[r.status] ??
                      "border-white/20 bg-white/5 text-white/60"
                  )}
                >
                  {r.statusAr ?? r.status}
                </span>
              </div>
              <p className="text-[11px] font-bold text-white/50">
                السبب: {r.reason ?? "—"}
              </p>
              {r.description && (
                <p className="text-[11px] leading-relaxed text-white/40">
                  {r.description}
                </p>
              )}
              {/* J2: ملاحظة قرار الفريق/سبب الرفض — مصدرها الخادم فقط */}
              {r.note && (
                <p className="rounded-xl border border-sovereign-gold/20 bg-sovereign-gold/5 px-3 py-2 text-[11px] font-bold leading-relaxed text-sovereign-gold/90">
                  ملاحظة الفريق: {r.note}
                </p>
              )}
              <p
                dir="ltr"
                className="flex items-center gap-1.5 text-[10px] font-bold text-white/35"
              >
                <Clock className="h-3 w-3" />
                {r.bookingRef ? `#${r.bookingRef}` : ""} ·{" "}
                {new Date(r.createdAt).toLocaleString("ar-DZ")}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ── عناصر مساعدة ── */
function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-white/50">{label}</span>
      <span className={cn("text-white", strong && "font-black text-sovereign-gold")}>
        {value}
      </span>
    </div>
  );
}

function ConfirmShell({
  title,
  children,
  onClose,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
}) {
  // قفل تمرير الخلفية — يُركّب المكون فقط حين يكون الحوار مفتوحاً
  useBodyScrollLock(true);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 overflow-y-auto bg-sovereign-black/80 backdrop-blur-sm"
      onClick={onClose}
    >
      <div className="flex min-h-full items-center justify-center p-4 pt-site-header">
      <div
        dir="rtl"
        className="w-full max-w-md rounded-[28px] border border-sovereign-gold/25 bg-sovereign-obsidian/95 p-6 text-white shadow-[0_0_60px_rgba(0,0,0,0.6)]"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="mb-4 text-base font-black tracking-tight text-sovereign-gold">
          {title}
        </h3>
        {children}
      </div>
      </div>
    </div>
  );
}

/* ══ H4: حوار تقديم مطالبة التأمين ═══════════════════════════════
 * الأدلة تُقرأ كـ data URLs على العميل للمعاينة فقط — التنظيف الحقيقي
 * (إسقاط EXIF/GPS) يتم على الخادم عبر sanitizeImageDataUrl (Phase F)،
 * وسقف المبلغ يُفرَض خادمياً (computeClaimCap) — لا ثقة بالعميل. */
interface EvidenceImage {
  name: string;
  dataUrl: string;
}

function ClaimDialog({
  booking,
  onClose,
  onSubmitted,
}: {
  booking: BookingItem;
  onClose: () => void;
  onSubmitted: (msg: string) => void;
}) {
  const [reason, setReason] = useState(CLAIM_REASONS_AR[0].value);
  const [amount, setAmount] = useState(String(Math.max(1, booking.totalPrice || 1)));
  const [description, setDescription] = useState("");
  const [evidence, setEvidence] = useState<EvidenceImage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    const files = Array.from(fileList).slice(0, 4);
    for (const f of files) {
      if (f.size > 4.5 * 1024 * 1024) {
        setError(`الصورة «${f.name}» أكبر من الحد المسموح (٤٫٥ ميغابايت)`);
        return;
      }
    }
    for (const f of files) {
      if (evidence.length >= 6) break;
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = typeof reader.result === "string" ? reader.result : null;
        if (dataUrl) {
          setEvidence((prev) =>
            prev.length >= 6 ? prev : [...prev, { name: f.name, dataUrl }]
          );
        }
      };
      reader.readAsDataURL(f);
    }
  };

  const submit = async () => {
    setError(null);
    const claimedAmount = Number.parseInt(amount, 10);
    if (!Number.isInteger(claimedAmount) || claimedAmount <= 0) {
      setError("المبلغ المطلوب يجب أن يكون دجراً صحيحاً موجباً");
      return;
    }
    setSubmitting(true);
    const r = await apiSend<{ claim?: { claimCap?: number } }>(
      "/api/insurance/claims",
      "POST",
      {
        bookingId: booking.id,
        reason,
        claimedAmount,
        description: description.trim() || null,
        evidence: evidence.map((e) => e.dataUrl),
      }
    );
    setSubmitting(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    onSubmitted(
      `تم استلام مطالبتك بمبلغ ${formatDZD(claimedAmount)} — قيد المراجعة وسيصلك إشعار بالقرار.`
    );
  };

  const fieldLabel =
    "text-[10px] font-black uppercase tracking-[0.15em] text-white/50";
  const fieldInput =
    "h-11 w-full rounded-2xl border border-white/10 bg-white/5 text-sm text-white focus-visible:ring-sovereign-gold";

  return (
    <ConfirmShell
      title={`مطالبة تأمين — ${booking.productName ?? "منتج"}`}
      onClose={onClose}
    >
      <p className="text-[11px] font-bold leading-relaxed text-white/50">
        هذا الحجز مؤمَّن — يُعتمد مبلغ التعويض ضمن سقف التغطية (ثمن خطة
        التأمين وكراء الحجز، أيّهما أدنى) ويُصرف إلى محفظتك بعد قرار الإدارة.
      </p>

      <div className="mt-4 space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="claim-reason" className={fieldLabel}>
            سبب المطالبة
          </label>
          <select
            id="claim-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className={cn(fieldInput, "appearance-none")}
            dir="rtl"
          >
            {CLAIM_REASONS_AR.map((r) => (
              <option key={r.value} value={r.value} className="bg-sovereign-black">
                {r.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="claim-amount" className={fieldLabel}>
            المبلغ المطلوب (دج)
          </label>
          <input
            id="claim-amount"
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className={cn(fieldInput, "appearance-none")}
            dir="ltr"
            aria-describedby="claim-amount-hint"
          />
          <p id="claim-amount-hint" className="text-[10px] text-white/35">
            كراء الحجز: {formatDZD(booking.totalPrice)} — لا يُعتمد فوق سقف التغطية.
          </p>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="claim-desc" className={fieldLabel}>
            وصف الحادثة <span className="text-white/30">(اختياري)</span>
          </label>
          <textarea
            id="claim-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            placeholder="اشرح ما حدث بالتفصيل لتسريع المراجعة…"
            className="w-full rounded-2xl border border-white/10 bg-white/5 p-3 text-xs text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="claim-evidence" className={fieldLabel}>
            أدلة مصوّرة <span className="text-white/30">(اختياري — حتى ٦ صور)</span>
          </label>
          <input
            id="claim-evidence"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            multiple
            onChange={(e) => onFiles(e.target.files)}
            className="h-11 w-full rounded-2xl border border-white/10 bg-white/5 p-2 text-[11px] text-white/60 file:mr-2 file:rounded-xl file:border-0 file:bg-sovereign-gold/15 file:px-3 file:py-1 file:text-[11px] file:font-black file:text-sovereign-gold"
          />
          {evidence.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {evidence.map((ev, i) => (
                <div key={i} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={ev.dataUrl}
                    alt={`دليل ${i + 1}`}
                    className="h-16 w-16 rounded-xl border border-white/10 object-cover"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setEvidence((prev) => prev.filter((_, j) => j !== i))
                    }
                    aria-label={`إزالة الدليل ${i + 1}`}
                    className="absolute -top-2 -left-2 flex h-6 w-6 items-center justify-center rounded-full border border-red-400/40 bg-sovereign-black text-red-300"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <p className="text-[10px] text-white/35">
            تُجرَّد الصور من بيانات EXIF/GPS تلقائياً قبل التخزين (خصوصيتك).
          </p>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="mt-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-3 text-[11px] font-bold text-red-300"
        >
          {error}
        </p>
      )}

      <SovereignButton
        variant="primary"
        size="md"
        className="mt-4 w-full"
        disabled={submitting}
        onClick={() => void submit()}
      >
        {submitting ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <ShieldAlert className="h-4 w-4" />
        )}
        إرسال المطالبة
      </SovereignButton>
    </ConfirmShell>
  );
}
