"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Scale,
  Gavel,
  FileWarning,
  RefreshCw,
  AlertCircle,
  ChevronDown,
  MessageSquare,
  History,
  Paperclip,
  User,
  Store,
  Flag,
  BadgeCheck,
  Download,
} from "lucide-react";
import { ReplyComposer } from "./disputes/reply-composer";
import { EvidenceAttach } from "./disputes/evidence-attach";
import { AdminResolution } from "./disputes/admin-resolution";
import { AppealForm } from "./disputes/appeal-form";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { GlassPanel } from "@/shared/components/sovereign/glass-panel";
import { cn } from "@/lib/utils";
import { isStaff } from "@/lib/roles";
import { apiGet, apiSend } from "@/lib/api-client";
import type { DisputeItem, LedgerCase, BookingItem } from "./types";
import { formatDZD } from "@/lib/dzd";
import { ESCROW_LABELS_AR as ESCROW_LABELS, BOOKING_STATUS_LABELS_AR as STATUS_LABELS } from "@/lib/status-labels";

const CLAIM_TYPES = [
  { value: "damage", label: "تلف في المنتج" },
  { value: "non_delivery", label: "عدم التسليم" },
  { value: "quality", label: "جودة دون الوصف" },
  { value: "general", label: "نزاع عام" },
];

/* ── أنواع محلية لملف النزاع الكامل (types.ts محمي من التعديل) ── */

interface DisputeDetailMessage {
  id: string;
  senderId: string | null;
  senderName: string | null;
  type: string;
  message: string;
  createdAt: string;
  isMine: boolean;
}

interface DisputeParty {
  id: string | null;
  name: string;
  isVerified: boolean;
  role?: string;
}

interface DisputeBookingSummary {
  id: string;
  productName: string | null;
  productImage: string | null;
  startDate: string | null;
  endDate: string | null;
  totalPrice: number;
  status: string;
  escrowStatus: string;
}

interface DisputeDetail {
  id: string;
  title: string | null;
  description: string | null;
  claimLabel: string;
  status: string;
  statusLabel: string;
  claimedAmount: number;
  createdAt: string;
  updatedAt: string;
  renter: DisputeParty | null;
  vendor: DisputeParty | null;
  booking: DisputeBookingSummary | null;
  myRole: string;
  viewerRole: string;
  messages: DisputeDetailMessage[];
}

interface EvidencePayload {
  kind: string;
  fileName: string;
  dataUrl: string;
  note: string | null;
}

const RESOLVABLE_STATUSES = ["filed", "under_review", "mediation", "appealed"];
const APPEALABLE_STATUSES = ["resolved", "closed"];

/**
 * فكّ رسالة دليل — رسائل الأدلة تُخزَّن في قاعدة البيانات كسلسلة JSON
 * { kind:"evidence", fileName, dataUrl, note } (آلية مسار
 * /api/disputes/[id]/evidence) وتُعرض هنا كبطاقة مرفق.
 */
function parseEvidence(raw: string): EvidencePayload | null {
  if (!raw.startsWith("{")) return null;
  try {
    const p = JSON.parse(raw) as Record<string, unknown>;
    if (
      p &&
      p.kind === "evidence" &&
      typeof p.fileName === "string" &&
      typeof p.dataUrl === "string"
    ) {
      return {
        kind: "evidence",
        fileName: p.fileName,
        dataUrl: p.dataUrl,
        note: typeof p.note === "string" ? p.note : null,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/** بطاقة مرفق دليل: اسم الملف + الملاحظة + معاينة الصورة + تنزيل. */
function EvidenceCard({ ev }: { ev: EvidencePayload }) {
  const isImage = ev.dataUrl.startsWith("data:image/");
  return (
    <div className="w-full max-w-sm rounded-2xl border border-sovereign-gold/25 bg-sovereign-gold/5 p-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Paperclip className="h-3.5 w-3.5 shrink-0 text-sovereign-gold" />
          <p dir="ltr" className="truncate text-xs font-bold text-white/80">
            {ev.fileName}
          </p>
        </div>
        <a
          href={ev.dataUrl}
          download={ev.fileName}
          className="flex shrink-0 items-center gap-1 text-[10px] font-black text-sovereign-gold underline underline-offset-4 hover:text-sovereign-gold-light"
        >
          <Download className="h-3 w-3" />
          تنزيل
        </a>
      </div>
      {ev.note && (
        <p className="mt-1 text-[10px] leading-relaxed text-white/45">{ev.note}</p>
      )}
      {isImage && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={ev.dataUrl}
          alt={`دليل: ${ev.fileName}`}
          className="mt-2 max-h-40 w-auto rounded-xl border border-white/10 object-contain"
        />
      )}
    </div>
  );
}

/** بطاقة مرفق مختصرة لعرض القائمة المنسدلة. */
function EvidenceInline({ ev }: { ev: EvidencePayload }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-sovereign-gold/25 bg-sovereign-gold/5 px-2.5 py-1.5">
      <Paperclip className="h-3 w-3 shrink-0 text-sovereign-gold" />
      <p dir="ltr" className="truncate text-[10px] font-bold text-white/70">
        {ev.fileName}
      </p>
      <a
        href={ev.dataUrl}
        download={ev.fileName}
        className="shrink-0 text-[9px] font-black text-sovereign-gold underline underline-offset-2"
      >
        تنزيل
      </a>
    </div>
  );
}

/* ── حوار ملف النزاع الكامل ── */

function DisputeDetailDialog({
  disputeId,
  onClose,
  onRefresh,
}: {
  disputeId: string;
  onClose: () => void;
  onRefresh: () => void;
}) {
  const [detail, setDetail] = useState<DisputeDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const detailAbortRef = useRef<AbortController | null>(null);

  const loadDetail = useCallback(() => {
    // ملاحظة: لا setState متزامن هنا (قاعدة set-state-in-effect) —
    // المؤشر يبدأ true من useState؛ الخطأ يُمسح عند النجاح في .then
    detailAbortRef.current?.abort();
    const ac = new AbortController();
    detailAbortRef.current = ac;
    apiGet<{ dispute?: DisputeDetail | null }>(`/api/disputes/${disputeId}`, { signal: ac.signal }).then((r) => {
      if (ac.signal.aborted) return;
      if (r.ok) {
        setDetail(r.data?.dispute ?? null);
        setError(null);
      } else {
        setError(r.error);
      }
    }).finally(() => {
      if (!ac.signal.aborted) setLoading(false);
    });
  }, [disputeId]);

  useEffect(() => {
    loadDetail();
    return () => detailAbortRef.current?.abort();
  }, [loadDetail]);

  const refreshAll = () => {
    loadDetail();
    onRefresh();
  };

  /** تنفيذ إجراء على الملف + تحديث الحوار والقائمة مع رسائل عربية داخلية. */
  const post = async (
    path: string,
    payload: Record<string, unknown>,
    onDone: () => void
  ) => {
    setActionError(null);
    setOkMsg(null);
    const r = await apiSend(`/api/disputes/${disputeId}${path}`, "POST", payload);
    if (!r.ok) {
      setActionError(r.error);
      return;
    }
    onDone();
    refreshAll();
  };

  const canResolve =
    !!detail &&
    isStaff(detail.viewerRole) &&
    RESOLVABLE_STATUSES.includes(detail.status);
  const canAppeal =
    !!detail &&
    detail.myRole === "owner" &&
    APPEALABLE_STATUSES.includes(detail.status);

  return (
    <Dialog open onOpenChange={(o) => (!o && onClose())}>
      <DialogContent className="max-h-[88vh] w-full gap-0 overflow-y-auto rounded-[32px] border-white/10 bg-sovereign-obsidian/95 p-0 backdrop-blur-xl sm:max-w-2xl">
        <div dir="rtl" className="space-y-5 p-5 sm:p-6">
          <DialogHeader className="space-y-1 text-right">
            <DialogTitle className="text-lg font-black tracking-tight text-sovereign-gold">
              ملف النزاع الكامل
            </DialogTitle>
            <DialogDescription className="text-[11px] leading-relaxed text-white/45">
              الأطراف، الحجز المتنازع عليه، سلسلة الرسائل والأدلة، والفصل أو الطعن
            </DialogDescription>
          </DialogHeader>

          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-20 rounded-2xl bg-white/5" />
              <Skeleton className="h-40 rounded-2xl bg-white/5" />
            </div>
          ) : error ? (
            <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
              <p className="text-xs font-bold text-red-300">{error}</p>
            </div>
          ) : detail ? (
            <>
              {/* ── رأس الملف ── */}
              <div className="space-y-2">
                <h3 className="text-base font-black text-white">
                  {detail.title ?? "نزاع بلا عنوان"}
                </h3>
                <p className="flex flex-wrap items-center gap-2 text-[10px] font-bold text-white/40">
                  <span className="rounded-full bg-white/5 px-2 py-0.5">
                    {detail.claimLabel}
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5",
                      detail.status === "resolved"
                        ? "bg-green-500/10 text-green-400"
                        : detail.status === "filed"
                          ? "bg-amber-500/10 text-amber-400"
                          : "bg-sovereign-gold/10 text-sovereign-gold"
                    )}
                  >
                    {detail.statusLabel}
                  </span>
                  <span>{formatDZD(detail.claimedAmount)}</span>
                  <span dir="ltr" className="font-mono">
                    {new Date(detail.createdAt).toLocaleDateString("ar-DZ")}
                  </span>
                </p>
                {detail.description && (
                  <p className="rounded-2xl border border-white/10 bg-white/[0.03] p-3 text-xs leading-relaxed text-white/65">
                    {detail.description}
                  </p>
                )}
              </div>

              {/* ── الطرفان + الحجز ── */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                  <p className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.2em] text-white/35">
                    <User className="h-3 w-3" />
                    المستأجر — صاحب النزاع
                  </p>
                  <p className="mt-1 flex items-center gap-1.5 text-sm font-black text-white">
                    {detail.renter?.name ?? "غير معروف"}
                    {detail.renter?.isVerified && (
                      <BadgeCheck className="h-3.5 w-3.5 text-sovereign-gold" />
                    )}
                  </p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                  <p className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.2em] text-white/35">
                    <Store className="h-3 w-3" />
                    المؤجر — بائع المنتج
                  </p>
                  <p className="mt-1 flex items-center gap-1.5 text-sm font-black text-white">
                    {detail.vendor?.name ?? "بدون بائع مرتبط"}
                    {detail.vendor?.isVerified && (
                      <BadgeCheck className="h-3.5 w-3.5 text-sovereign-gold" />
                    )}
                  </p>
                </div>
              </div>

              {detail.booking && (
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                  <p className="text-[9px] font-black uppercase tracking-[0.2em] text-white/35">
                    الحجز المتنازع عليه
                  </p>
                  <p className="mt-1 text-xs font-bold text-white/75">
                    {detail.booking.productName ?? "حجز"} ·{" "}
                    {formatDZD(detail.booking.totalPrice)}
                  </p>
                  <p className="mt-0.5 text-[10px] font-bold text-white/40">
                    الحالة:{" "}
                    {STATUS_LABELS[detail.booking.status] ??
                      detail.booking.status}{" "}
                    · الضمان:{" "}
                    {ESCROW_LABELS[detail.booking.escrowStatus] ??
                      detail.booking.escrowStatus}
                    {(detail.booking.startDate || detail.booking.endDate) &&
                      ` · ${detail.booking.startDate ?? "؟"} → ${
                        detail.booking.endDate ?? "؟"
                      }`}
                  </p>
                </div>
              )}

              {/* ── سلسلة الرسائل والأدلة ── */}
              <div className="space-y-2">
                <p className="text-[11px] font-black text-white/60">
                  سلسلة العدالة (رسائل، أدلة، وأحكام النظام)
                </p>
                <ol className="max-h-80 space-y-3 overflow-y-auto rounded-2xl border border-white/10 bg-black/20 p-4">
                  {detail.messages.map((m) => {
                    const ev = m.type !== "system" ? parseEvidence(m.message) : null;
                    return (
                      <li
                        key={m.id}
                        className={cn("flex gap-3", m.type === "system" && "opacity-70")}
                      >
                        <span
                          className={cn(
                            "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                            m.type === "system"
                              ? "bg-white/5 text-white/40"
                              : ev
                                ? "bg-sovereign-gold/15 text-sovereign-gold"
                                : m.isMine
                                  ? "bg-sovereign-gold/15 text-sovereign-gold"
                                  : "bg-white/10 text-white/70"
                          )}
                        >
                          {m.type === "system" ? (
                            <History className="h-3.5 w-3.5" />
                          ) : ev ? (
                            <Paperclip className="h-3.5 w-3.5" />
                          ) : m.type === "appeal" ? (
                            <Flag className="h-3.5 w-3.5" />
                          ) : (
                            <MessageSquare className="h-3.5 w-3.5" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          {m.type !== "system" && m.senderName && (
                            <p className="text-[10px] font-black text-white/40">
                              {m.senderName}
                              {m.isMine ? " · أنت" : ""}
                            </p>
                          )}
                          {ev ? (
                            <EvidenceCard ev={ev} />
                          ) : (
                            <p
                              className={cn(
                                "whitespace-pre-wrap text-xs leading-relaxed",
                                m.type === "system"
                                  ? "text-white/50"
                                  : m.type === "appeal"
                                    ? "text-amber-300/90"
                                    : "text-white/80"
                              )}
                            >
                              {m.message}
                            </p>
                          )}
                          <p dir="ltr" className="text-[9px] font-mono text-white/25">
                            {new Date(m.createdAt).toLocaleString("ar-DZ")}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>

              {/* ── الرد ── */}
              <ReplyComposer post={post} detailId={detail.id} onOk={setOkMsg} onError={setActionError} />

              {/* ── إرفاق دليل ── */}
              <EvidenceAttach post={post} onOk={setOkMsg} onError={setActionError} />

              {/* ── الفصل (إدارة العدالة) ── */}
              {canResolve && (
                <AdminResolution post={post} onOk={setOkMsg} />
              )}

              {/* ── الطعن (صاحب النزاع على ملف محلول/مغلق) ── */}
              {canAppeal && (
                <AppealForm post={post} onOk={setOkMsg} onError={setActionError} />
              )}
            </>
          ) : null}

          {/* ── رسائل الإجراءات ── */}
          {actionError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-2xl border border-red-500/30 bg-red-500/10 p-3"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
              <p className="text-[11px] font-bold text-red-300">{actionError}</p>
            </div>
          )}
          {okMsg && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-2xl border border-green-500/30 bg-green-500/10 p-3"
            >
              <History className="h-3.5 w-3.5 shrink-0 text-green-400" />
              <p className="text-[11px] font-bold text-green-300">{okMsg}</p>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface DisputesData {
  mine: DisputeItem[];
  ledger: LedgerCase[];
}

/** قسم العدالة: نزاعاتي + فتح نزاع + ملف النزاع الكامل + السجل العام. */
export function DisputesView({
  session,
  refreshKey,
  onRequireLogin,
  onDisputeCreated,
}: {
  session: { id: string } | null;
  refreshKey: number;
  onRequireLogin: () => void;
  onDisputeCreated: () => void;
}) {
  const [data, setData] = useState<DisputesData | null>(null);
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);

  // Form state
  const [formBooking, setFormBooking] = useState("");
  const [formTitle, setFormTitle] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formType, setFormType] = useState("damage");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const bookingsAbortRef = useRef<AbortController | null>(null);

  // نفس نمط الكتالوج المُثبت — آخر استجابة فقط تكتب الحالة
  const load = useCallback(() => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    apiGet<DisputesData>("/api/disputes", { signal: ac.signal }).then((r) => {
      if (ac.signal.aborted) return;
      if (r.ok) {
        setData(r.data);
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
  }, [load, session, refreshKey]);

  // حجوزات المستخدم (لاختيار الحجز المتنازع عليه) — تُجلب فقط عند وجود جلسة
  useEffect(() => {
    if (!session) return;
    const ac = new AbortController();
    bookingsAbortRef.current = ac;
    apiGet<{ bookings?: BookingItem[] }>("/api/bookings", { signal: ac.signal }).then((r) => {
      if (ac.signal.aborted) return;
      const list = r.ok ? r.data?.bookings : undefined;
      if (Array.isArray(list)) setBookings(list);
    });
    return () => ac.abort();
  }, [session, refreshKey]);

  const eligibleBookings = (
    session ? bookings : []
  ).filter((b) => b.status === "completed" || b.status === "active");

  const submitDispute = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);
    setOkMsg(null);
    if (!session) {
      onRequireLogin();
      return;
    }
    setSubmitting(true);
    const r = await apiSend<{ dispute?: { title?: string | null } | null }>(
      "/api/disputes",
      "POST",
      {
        bookingId: formBooking,
        title: formTitle,
        description: formDesc,
        claimType: formType,
      }
    );
    if (!r.ok) {
      setFormError(r.error);
    } else {
      setOkMsg(`تم فتح ملف النزاع «${r.data?.dispute?.title ?? formTitle}» بنجاح`);
      setFormBooking("");
      setFormTitle("");
      setFormDesc("");
      load();
      onDisputeCreated();
    }
    setSubmitting(false);
  };

  return (
    <section aria-label="قسم العدالة والنزاعات" className="w-full max-w-4xl space-y-6">
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10">
            <Scale className="h-5 w-5 text-sovereign-gold" />
          </div>
          <div>
            <h2 className="text-lg font-black tracking-tight text-white">ميثاق العدالة</h2>
            <p className="text-[11px] font-bold text-white/40">
              فتح النزاعات، متابعتها، والسجل العام الشفاف للمحسومة
            </p>
          </div>
        </div>
        <SovereignButton variant="ghost" size="sm" onClick={load} aria-label="تحديث العدالة">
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

      {/* ── فتح نزاع جديد ── */}
      <GlassPanel
        variant="obsidian"
        gradientBorder
        className="rounded-[32px] p-6"
      >
        <h3 className="flex items-center gap-2 text-sm font-black text-white">
          <Gavel className="h-4 w-4 text-sovereign-gold" />
          فتح ملف نزاع جديد
        </h3>

        {!session ? (
          <div className="mt-4 flex flex-col items-start gap-3">
            <p className="text-xs leading-relaxed text-white/50">
              فتح النزاعات متاح للأعضاء المسجّلين فقط — سجّل دخولك للاستفادة من ميثاق العدالة.
            </p>
            <SovereignButton variant="secondary" size="sm" onClick={onRequireLogin}>
              تسجيل الدخول
            </SovereignButton>
          </div>
        ) : eligibleBookings.length === 0 ? (
          <p className="mt-4 rounded-2xl border border-dashed border-white/10 p-4 text-center text-[11px] font-bold text-white/35">
            لا توجد حجوزات مكتملة أو قيد التنفيذ لفتح نزاع عليها
          </p>
        ) : (
          <form onSubmit={submitDispute} className="mt-5 space-y-4" noValidate>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label className="text-[11px] font-black text-white/60">
                  الحجز المتنازع عليه
                </Label>
                <Select value={formBooking} onValueChange={setFormBooking} dir="rtl">
                  <SelectTrigger className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-right text-xs text-white">
                    <SelectValue placeholder="اختر الحجز" />
                  </SelectTrigger>
                  <SelectContent dir="rtl">
                    {eligibleBookings.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.productName ?? "حجز"} · {formatDZD(b.totalPrice)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label className="text-[11px] font-black text-white/60">نوع الادعاء</Label>
                <Select value={formType} onValueChange={setFormType} dir="rtl">
                  <SelectTrigger className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-right text-xs text-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent dir="rtl">
                    {CLAIM_TYPES.map((t) => (
                      <SelectItem key={t.value} value={t.value}>
                        {t.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="dispute-title" className="text-[11px] font-black text-white/60">
                عنوان النزاع
              </Label>
              <Input
                id="dispute-title"
                required
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="مثال: تلف في منطقة التطريز"
                className="h-11 rounded-2xl border-white/10 bg-white/5 text-right text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="dispute-desc" className="text-[11px] font-black text-white/60">
                تفصيل الادعاء (اختياري)
              </Label>
              <Textarea
                id="dispute-desc"
                value={formDesc}
                onChange={(e) => setFormDesc(e.target.value)}
                rows={3}
                placeholder="اشرح ما حدث بالتفصيل ليساعد وسيط العدالة..."
                className="rounded-2xl border-white/10 bg-white/5 text-right text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
              />
            </div>

            {formError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-2xl border border-red-500/30 bg-red-500/10 p-3"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
                <p className="text-[11px] font-bold text-red-300">{formError}</p>
              </div>
            )}
            {okMsg && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-2xl border border-green-500/30 bg-green-500/10 p-3"
              >
                <History className="h-3.5 w-3.5 shrink-0 text-green-400" />
                <p className="text-[11px] font-bold text-green-300">{okMsg}</p>
              </div>
            )}

            <SovereignButton
              type="submit"
              variant="primary"
              size="md"
              isLoading={submitting}
              className="w-full"
            >
              فتح ملف النزاع
            </SovereignButton>
          </form>
        )}
      </GlassPanel>

      {/* ── نزاعاتي ── */}
      {loading ? (
        <Skeleton className="h-48 rounded-[32px] bg-white/5" />
      ) : (
        <div className="space-y-4">
          <h3 className="flex items-center gap-2 text-sm font-black text-white/80">
            <FileWarning className="h-4 w-4 text-sovereign-gold" />
            نزاعاتي
            {data?.mine.length ? (
              <span className="rounded-full bg-sovereign-gold/10 px-2 py-0.5 text-[10px] text-sovereign-gold">
                {data.mine.length}
              </span>
            ) : null}
          </h3>

          {!session || data?.mine.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-white/10 p-6 text-center text-[11px] font-bold text-white/35">
              {session ? "لا نزاعات مفتوحة باسمك — سجل نظيف" : "سجّل الدخول لعرض نزاعاتك"}
            </p>
          ) : (
            data?.mine.map((d) => {
              const open = openId === d.id;
              return (
                <article
                  key={d.id}
                  className="overflow-hidden rounded-[28px] border border-white/10 bg-sovereign-obsidian/60 backdrop-blur-xl"
                >
                  <button
                    onClick={() => setOpenId(open ? null : d.id)}
                    className="flex w-full items-center justify-between gap-4 p-5 text-right transition hover:bg-white/[0.03]"
                    aria-expanded={open}
                  >
                    <div className="space-y-1.5">
                      <h4 className="text-sm font-black text-white">{d.title}</h4>
                      <p className="flex flex-wrap items-center gap-2 text-[10px] font-bold text-white/40">
                        <span className="rounded-full bg-white/5 px-2 py-0.5">
                          {d.claimLabel}
                        </span>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5",
                            d.status === "resolved"
                              ? "bg-green-500/10 text-green-400"
                              : d.status === "filed"
                                ? "bg-amber-500/10 text-amber-400"
                                : "bg-sovereign-gold/10 text-sovereign-gold"
                          )}
                        >
                          {d.statusLabel}
                        </span>
                        <span>{formatDZD(d.claimedAmount)}</span>
                      </p>
                    </div>
                    <ChevronDown
                      className={cn(
                        "h-4 w-4 shrink-0 text-white/40 transition",
                        open && "rotate-180"
                      )}
                    />
                  </button>

                  {open && (
                    <div className="space-y-4 border-t border-white/5 bg-black/20 p-5">
                      <SovereignButton
                        variant="secondary"
                        size="sm"
                        onClick={() => setDetailId(d.id)}
                      >
                        <Scale className="h-4 w-4" />
                        فتح ملف النزاع الكامل — الأطراف والحجز والرد والفصل
                      </SovereignButton>
                      <ol className="max-h-72 space-y-3 overflow-y-auto">
                        {d.messages.map((m) => {
                          const ev =
                            m.type !== "system" ? parseEvidence(m.message) : null;
                          return (
                            <li
                              key={m.id}
                              className={cn(
                                "flex gap-3",
                                m.type === "system" && "opacity-70"
                              )}
                            >
                              <span
                                className={cn(
                                  "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                                  m.type === "system"
                                    ? "bg-white/5 text-white/40"
                                    : ev
                                      ? "bg-sovereign-gold/15 text-sovereign-gold"
                                      : m.isMine
                                        ? "bg-sovereign-gold/15 text-sovereign-gold"
                                        : "bg-white/10 text-white/70"
                                )}
                              >
                                {m.type === "system" ? (
                                  <History className="h-3.5 w-3.5" />
                                ) : ev ? (
                                  <Paperclip className="h-3.5 w-3.5" />
                                ) : (
                                  <MessageSquare className="h-3.5 w-3.5" />
                                )}
                              </span>
                              <div className="min-w-0 space-y-0.5">
                                {ev ? (
                                  <EvidenceInline ev={ev} />
                                ) : (
                                  <p className="text-xs leading-relaxed text-white/75">
                                    {m.message}
                                  </p>
                                )}
                                <p dir="ltr" className="text-[9px] font-mono text-white/25">
                                  {new Date(m.createdAt).toLocaleString("ar-DZ")}
                                </p>
                              </div>
                            </li>
                          );
                        })}
                      </ol>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      )}

      {/* ── سجل العدالة العام ── */}
      <div className="space-y-4">
        <h3 className="flex items-center gap-2 text-sm font-black text-white/80">
          <Scale className="h-4 w-4 text-sovereign-gold" />
          السجل العام — محسومة بشفافية
        </h3>
        {loading ? (
          <Skeleton className="h-32 rounded-[28px] bg-white/5" />
        ) : data && data.ledger.length > 0 ? (
          <div className="space-y-3">
            {data.ledger.map((c) => (
              <article
                key={c.id}
                className="flex items-start justify-between gap-4 rounded-[24px] border border-white/10 bg-white/[0.03] p-5"
              >
                <div className="space-y-1">
                  <p className="text-[10px] font-black uppercase tracking-[0.2em] text-sovereign-gold/70">
                    {c.claimLabel}
                  </p>
                  <p className="text-xs leading-relaxed text-white/60">
                    {c.description}
                  </p>
                  <p dir="ltr" className="text-[9px] font-mono text-white/25">
                    {new Date(c.resolvedAt).toLocaleDateString("ar-DZ")}
                  </p>
                </div>
                <div className="shrink-0 text-center">
                  <p className="text-[10px] font-bold text-white/35">قيمة الادعاء</p>
                  <p className="text-sm font-black text-white/80">
                    {formatDZD(c.claimedAmount)}
                  </p>
                  <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-green-500/10 px-2 py-0.5 text-[9px] font-black text-green-400">
                    حُسمت بعدالة
                  </span>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="rounded-2xl border border-dashed border-white/10 p-6 text-center text-[11px] font-bold text-white/35">
            لا أحكام محسومة بعد
          </p>
        )}
      </div>

      {/* ── حوار ملف النزاع الكامل ── */}
      {detailId && (
        <DisputeDetailDialog
          disputeId={detailId}
          onClose={() => setDetailId(null)}
          onRefresh={load}
        />
      )}
    </section>
  );
}
