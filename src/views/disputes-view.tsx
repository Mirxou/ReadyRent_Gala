"use client";

import React, { useCallback, useEffect, useState } from "react";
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
  Send,
  User,
  Store,
  Flag,
  BadgeCheck,
  Download,
} from "lucide-react";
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
import type { DisputeItem, LedgerCase, BookingItem } from "./types";
import { formatDZD } from "@/lib/payments/dzd";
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

const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024;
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

  // الرد
  const [reply, setReply] = useState("");
  const [replying, setReplying] = useState(false);

  // إرفاق دليل
  const [evFile, setEvFile] = useState<File | null>(null);
  const [evNote, setEvNote] = useState("");
  const [uploading, setUploading] = useState(false);

  // الفصل (إدارة)
  const [resolution, setResolution] = useState("approved");
  const [resolveNote, setResolveNote] = useState("");
  const [resolving, setResolving] = useState(false);

  // الطعن (صاحب النزاع)
  const [appealReason, setAppealReason] = useState("");
  const [appealDesc, setAppealDesc] = useState("");
  const [appealing, setAppealing] = useState(false);

  const loadDetail = useCallback(() => {
    // ملاحظة: لا setState متزامن هنا (قاعدة set-state-in-effect) —
    // المؤشر يبدأ true من useState؛ الخطأ يُمسح عند النجاح في .then
    fetch(`/api/disputes/${disputeId}`)
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setDetail(json?.dispute ?? null);
        setError(null);
      })
      .catch((e) =>
        setError(e instanceof Error ? e.message : "تعذّر تحميل ملف النزاع")
      )
      .finally(() => setLoading(false));
  }, [disputeId]);

  useEffect(() => {
    loadDetail();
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
    try {
      const res = await fetch(`/api/disputes/${disputeId}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setActionError(json?.error ?? "تعذّر تنفيذ الإجراء — حاول مجدداً");
        return;
      }
      onDone();
      refreshAll();
    } catch {
      setActionError("تعذّر الاتصال بالخادم");
    }
  };

  const sendReply = async () => {
    const content = reply.trim();
    if (!content) {
      setActionError("محتوى الرسالة مطلوب");
      return;
    }
    setReplying(true);
    await post("/messages", { content }, () => {
      setReply("");
      setOkMsg("أُرسلت رسالتك إلى ملف النزاع");
    });
    setReplying(false);
  };

  const uploadEvidence = async () => {
    if (!evFile) {
      setActionError("اختر ملف الدليل أولاً");
      return;
    }
    if (evFile.size > MAX_EVIDENCE_BYTES) {
      setActionError("حجم الدليل يتجاوز 5 ميجابايت");
      return;
    }
    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("read"));
        reader.readAsDataURL(evFile);
      });
      await post(
        "/evidence",
        {
          fileName: evFile.name,
          dataUrl,
          note: evNote.trim() || undefined,
        },
        () => {
          setEvFile(null);
          setEvNote("");
          setOkMsg("أُرفق الدليل بملف النزاع");
        }
      );
    } catch {
      setActionError("تعذّرت قراءة الملف — حاول مجدداً");
    } finally {
      setUploading(false);
    }
  };

  const doResolve = async () => {
    setResolving(true);
    await post(
      "/resolve",
      { resolution, note: resolveNote.trim() || undefined },
      () => {
        setResolveNote("");
        setOkMsg(
          resolution === "approved"
            ? "تم الفصل في النزاع — ادعاء المستأجر مقبول"
            : "تم الفصل في النزاع — الادعاء مرفوض"
        );
      }
    );
    setResolving(false);
  };

  const doAppeal = async () => {
    const reason = appealReason.trim();
    if (!reason) {
      setActionError("سبب الطعن مطلوب");
      return;
    }
    setAppealing(true);
    await post(
      "/appeal",
      { reason, description: appealDesc.trim() || undefined },
      () => {
        setAppealReason("");
        setAppealDesc("");
        setOkMsg("قُدّم طعنك — عاد ملف النزاع للمراجعة بحالة «استئناف»");
      }
    );
    setAppealing(false);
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
              <div className="space-y-2">
                <Label
                  htmlFor={`reply-${detail.id}`}
                  className="text-[11px] font-black text-white/60"
                >
                  الرد على ملف النزاع
                </Label>
                <Textarea
                  id={`reply-${detail.id}`}
                  rows={2}
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  maxLength={2000}
                  placeholder="اكتب ردك أو توضيحك لوسيط العدالة..."
                  className="rounded-2xl border-white/10 bg-white/5 text-right text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
                />
                <SovereignButton
                  variant="primary"
                  size="sm"
                  onClick={sendReply}
                  disabled={replying || !reply.trim()}
                  isLoading={replying}
                >
                  <Send className="h-3.5 w-3.5" />
                  إرسال الرد
                </SovereignButton>
              </div>

              {/* ── إرفاق دليل ── */}
              <div className="space-y-2 rounded-2xl border border-dashed border-white/15 p-4">
                <Label className="flex items-center gap-1.5 text-[11px] font-black text-white/60">
                  <Paperclip className="h-3 w-3 text-sovereign-gold" />
                  إرفاق دليل (صورة أو فيديو MP4 — 5 ميجابايت كحد أقصى)
                </Label>
                <Input
                  type="file"
                  accept="image/*,video/mp4"
                  aria-label="اختيار ملف الدليل"
                  onChange={(e) => setEvFile(e.target.files?.[0] ?? null)}
                  className="h-11 rounded-2xl border-white/10 bg-white/5 text-xs text-white/70 file:ms-3 file:rounded-full file:border-0 file:bg-sovereign-gold/15 file:px-3 file:py-1 file:text-[10px] file:font-bold file:text-sovereign-gold"
                />
                <Input
                  value={evNote}
                  onChange={(e) => setEvNote(e.target.value)}
                  maxLength={500}
                  placeholder="ملاحظة على الدليل (اختياري)"
                  className="h-11 rounded-2xl border-white/10 bg-white/5 text-right text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
                />
                <SovereignButton
                  variant="secondary"
                  size="sm"
                  onClick={uploadEvidence}
                  disabled={uploading || !evFile}
                  isLoading={uploading}
                >
                  <Paperclip className="h-3.5 w-3.5" />
                  إرفاق الدليل بالملف
                </SovereignButton>
              </div>

              {/* ── الفصل (إدارة العدالة) ── */}
              {canResolve && (
                <div className="space-y-3 rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/5 p-4">
                  <h4 className="flex items-center gap-2 text-xs font-black text-sovereign-gold">
                    <Gavel className="h-4 w-4" />
                    الفصل في النزاع — صلاحية الإدارة
                  </h4>
                  <Select value={resolution} onValueChange={setResolution} dir="rtl">
                    <SelectTrigger className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-right text-xs text-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent dir="rtl">
                      <SelectItem value="approved">قبول ادعاء المستأجر</SelectItem>
                      <SelectItem value="rejected">رفض الادعاء</SelectItem>
                    </SelectContent>
                  </Select>
                  <Input
                    value={resolveNote}
                    onChange={(e) => setResolveNote(e.target.value)}
                    maxLength={500}
                    placeholder="سبب الفصل (اختياري — يظهر للطرفين)"
                    className="h-11 rounded-2xl border-white/10 bg-white/5 text-right text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
                  />
                  <SovereignButton
                    variant="primary"
                    size="sm"
                    onClick={doResolve}
                    disabled={resolving}
                    isLoading={resolving}
                  >
                    <Gavel className="h-3.5 w-3.5" />
                    إصدار الحكم
                  </SovereignButton>
                </div>
              )}

              {/* ── الطعن (صاحب النزاع على ملف محلول/مغلق) ── */}
              {canAppeal && (
                <div className="space-y-3 rounded-2xl border border-amber-500/25 bg-amber-500/5 p-4">
                  <h4 className="flex items-center gap-2 text-xs font-black text-amber-300">
                    <Flag className="h-4 w-4" />
                    تقديم طعن على الحكم — حق صاحب النزاع
                  </h4>
                  <Input
                    value={appealReason}
                    onChange={(e) => setAppealReason(e.target.value)}
                    maxLength={500}
                    placeholder="سبب الطعن (مطلوب)"
                    className="h-11 rounded-2xl border-white/10 bg-white/5 text-right text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
                  />
                  <Textarea
                    value={appealDesc}
                    onChange={(e) => setAppealDesc(e.target.value)}
                    rows={2}
                    maxLength={2000}
                    placeholder="تفاصيل إضافية داعمة للطعن (اختياري)"
                    className="rounded-2xl border-white/10 bg-white/5 text-right text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
                  />
                  <SovereignButton
                    variant="secondary"
                    size="sm"
                    onClick={doAppeal}
                    disabled={appealing || !appealReason.trim()}
                    isLoading={appealing}
                  >
                    <Flag className="h-3.5 w-3.5" />
                    تقديم الطعن
                  </SovereignButton>
                </div>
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

interface JusticeData {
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
  const [data, setData] = useState<JusticeData | null>(null);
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

  const load = useCallback(() => {
    fetch("/api/disputes")
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setData(json);
        setError(null);
      })
      .catch(() => setError("تعذّر تحميل ملفات العدالة — حاول مجدداً"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load, session, refreshKey]);

  // حجوزات المستخدم (لاختيار الحجز المتنازع عليه) — تُجلب فقط عند وجود جلسة
  useEffect(() => {
    if (!session) return;
    fetch("/api/bookings")
      .then(async (res) => {
        const json = await res.json();
        if (res.ok && Array.isArray(json.bookings)) setBookings(json.bookings);
      })
      .catch(() => {});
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
    try {
      const res = await fetch("/api/disputes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: formBooking,
          title: formTitle,
          description: formDesc,
          claimType: formType,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setFormError(json?.error ?? "تعذّر فتح النزاع — حاول مجدداً");
        return;
      }
      setOkMsg(`تم فتح ملف النزاع «${json.dispute?.title ?? formTitle}» بنجاح`);
      setFormBooking("");
      setFormTitle("");
      setFormDesc("");
      load();
      onDisputeCreated();
    } catch {
      setFormError("تعذّر الاتصال بالخادم");
    } finally {
      setSubmitting(false);
    }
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
