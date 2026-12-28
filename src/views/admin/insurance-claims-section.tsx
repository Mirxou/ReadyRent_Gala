// ═══════════════════════════════════════════════════════════════
// قسم طابور مطالبات التأمين (Phase H/H4) — عرض الإدارة:
// المطالبات المقدَّمة + الالتزام المفتوح (sum المطالبات النشطة) +
// اتخاذ القرار (review / approve بمبلغ ≤ السقف / reject بسبب /
// pay — الصرف يُرجِع التعويض لمحفظة المستأجر على الخادم عبر
// postMoneyEvent + قيد إيراد سالب).
// قسم مستقل في المنسّق الرقيق AdminSections (system-view)، نمط
// withdraw-requests-section نفسه حرفياً.
// ═══════════════════════════════════════════════════════════════

"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, ShieldAlert } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDZD } from "@/lib/dzd";
import { apiGet, apiSend } from "@/lib/api-client";
import { useStaffFetch } from "./use-staff-fetch";

interface AdminClaimRow {
  id: string;
  userId: string;
  bookingId: string;
  status: string;
  statusAr: string;
  reasonAr: string;
  claimedAmount: number;
  approvedAmount: number | null;
  adminNote: string | null;
  evidenceCount: number;
  createdAt: string;
  userName: string;
  userEmail: string;
  bookingName: string | null;
  bookingTotal: number | null;
  planNameAr: string | null;
  maxCoverage: number | null;
}

type ClaimAction = "review" | "approve" | "reject" | "pay";

export function InsuranceClaimsSection({
  me,
  refreshKey,
}: {
  me: { id: string; role: string };
  refreshKey: number;
}) {
  const [rows, setRows] = useState<AdminClaimRow[]>([]);
  const [openCommitted, setOpenCommitted] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // مدخلات القرار لكل صف: سبب الرفض/الملاحظة (note) + مبلغ الاعتماد (amount)
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [version, setVersion] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);

  useStaffFetch(
    me.role,
    async (alive) => {
      setLoading(true);
      apiGet<{
        claims?: AdminClaimRow[];
        openCommitted?: number;
      }>("/api/insurance/claims")
        .then((r) => {
          if (!alive()) return;
          if (!r.ok || !r.data) throw new Error(r.ok ? "لا بيانات" : r.error);
          setRows(r.data.claims ?? []);
          setOpenCommitted(r.data.openCommitted ?? 0);
          setError(null);
        })
        .catch((e) => {
          if (alive())
            setError(
              e instanceof Error && e.message
                ? e.message
                : "تعذّر تحميل طابور المطالبات — حاول مجدداً"
            );
        })
        .finally(() => {
          if (alive()) setLoading(false);
        });
    },
    [refreshKey, version]
  );

  // تأكيد عابر يختفي بعد 4 ثوانٍ
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const act = async (row: AdminClaimRow, action: ClaimAction) => {
    const note = (notes[row.id] ?? "").trim();
    setError(null);
    if (action === "reject" && note.length < 3) {
      setError("سبب الرفض مطلوب — اكتبه في خانة الملاحظة بجانب المطالبة أولاً");
      return;
    }
    let approvedAmount: number | undefined;
    if (action === "approve") {
      const raw = (amounts[row.id] ?? "").trim();
      if (raw === "") {
        approvedAmount = undefined; // الافتراضي الخادمي: المبلغ المطلوب
      } else {
        const parsed = Number.parseInt(raw, 10);
        if (!Number.isInteger(parsed) || parsed <= 0) {
          setError("مبلغ الاعتماد يجب أن يكون دجراً صحيحاً موجباً");
          return;
        }
        approvedAmount = parsed;
      }
    }
    setBusyId(row.id);
    try {
      const r = await apiSend<{ money?: { credited?: number } | null }>(
        `/api/admin/insurance/claims/${row.id}`,
        "PATCH",
        {
          action,
          ...(action === "approve" && approvedAmount !== undefined
            ? { approvedAmount }
            : {}),
          ...(note ? { note } : {}),
        }
      );
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setNotice(
        action === "review"
          ? "أُرسلت المطالبة إلى المراجعة"
          : action === "approve"
            ? `تم اعتماد المطالبة بمبلغ ${formatDZD(approvedAmount ?? row.claimedAmount)} — بانتظار الصرف`
            : action === "pay"
              ? `تم صرف التعويض (${formatDZD(r.data?.money?.credited ?? 0)}) إلى محفظة المستأجر`
              : "تم رفض المطالبة — بوابة الحجز أُحرِّرت"
      );
      setVersion((v) => v + 1);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section
      aria-label="طابور مطالبات التأمين"
      className="rounded-[28px] border border-white/10 bg-sovereign-obsidian/60 p-5"
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-black text-white/80">
          <ShieldAlert className="h-4 w-4 text-sovereign-gold" />
          طابور مطالبات التأمين
        </h3>
        <span className="rounded-full border border-sovereign-gold/30 bg-sovereign-gold/10 px-3 py-1 text-[10px] font-black text-sovereign-gold">
          التزام مفتوح: {formatDZD(openCommitted)}
        </span>
      </div>

      {error && (
        <div className="mb-3 flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{error}</p>
        </div>
      )}
      {notice && (
        <div className="mb-3 flex items-center gap-3 rounded-2xl border border-green-500/30 bg-green-500/10 p-4">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-green-400" />
          <p className="text-xs font-bold text-green-300">{notice}</p>
        </div>
      )}

      {loading ? (
        <Skeleton className="h-48 rounded-[24px] bg-white/5" />
      ) : rows.length === 0 ? (
        <p className="py-8 text-center text-xs font-bold text-white/40">
          لا مطالبات تأمين — الطابور فارغ
        </p>
      ) : (
        <ul className="max-h-96 space-y-3 overflow-y-auto ps-1">
          {rows.map((r) => {
            const actionable =
              r.status === "submitted" ||
              r.status === "under_review" ||
              r.status === "approved";
            return (
              <li
                key={r.id}
                className="rounded-2xl border border-white/5 bg-white/[0.02] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-black text-white/85">
                      {r.userName} — {r.reasonAr} — {r.bookingName ?? "منتج"}
                    </p>
                    <p className="truncate text-[11px] text-white/40">
                      الخطة: {r.planNameAr ?? "غير مرتبطة"}
                      {r.maxCoverage ? ` (تغطية حتى ${formatDZD(r.maxCoverage)})` : ""}
                      {" · "}كراء الحجز: {formatDZD(r.bookingTotal ?? 0)}
                      {r.evidenceCount > 0 ? ` · ${r.evidenceCount} دليل مصوّر` : ""}
                    </p>
                    <p className="mt-1 text-[11px] font-bold text-white/50">
                      الحالة: {r.statusAr}
                      {r.approvedAmount ? ` — معتمد: ${formatDZD(r.approvedAmount)}` : ""}
                      {r.adminNote ? ` — ${r.adminNote}` : ""}
                    </p>
                  </div>
                  <span className="shrink-0 text-sm font-black text-sovereign-gold" dir="ltr">
                    {formatDZD(r.claimedAmount)}
                  </span>
                </div>

                {actionable && (
                  <div className="mt-3 space-y-2">
                    <input
                      value={notes[r.id] ?? ""}
                      onChange={(e) =>
                        setNotes((prev) => ({ ...prev, [r.id]: e.target.value }))
                      }
                      placeholder="ملاحظة القرار أو سبب الرفض (إلزامي عند الرفض)"
                      className="h-10 min-w-56 w-full rounded-xl border border-white/10 bg-white/5 px-3 text-[11px] text-white placeholder:text-white/25"
                      aria-label={`ملاحظة قرار المطالبة ${r.id}`}
                    />
                    {r.status === "under_review" && (
                      <input
                        value={amounts[r.id] ?? ""}
                        onChange={(e) =>
                          setAmounts((prev) => ({
                            ...prev,
                            [r.id]: e.target.value,
                          }))
                        }
                        placeholder={`مبلغ الاعتماد (الافتراضي: ${r.claimedAmount})`}
                        inputMode="numeric"
                        dir="ltr"
                        className="h-10 min-w-56 w-full rounded-xl border border-white/10 bg-white/5 px-3 text-[11px] text-white placeholder:text-white/25"
                        aria-label={`مبلغ اعتماد المطالبة ${r.id}`}
                      />
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      {r.status === "submitted" && (
                        <button
                          onClick={() => void act(r, "review")}
                          disabled={busyId === r.id}
                          className="min-h-10 rounded-xl border border-white/20 bg-white/5 px-4 text-[11px] font-black text-white/70 transition hover:bg-white/10 disabled:opacity-50"
                        >
                          إلى المراجعة
                        </button>
                      )}
                      {r.status === "under_review" && (
                        <button
                          onClick={() => void act(r, "approve")}
                          disabled={busyId === r.id}
                          className="min-h-10 rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-4 text-[11px] font-black text-emerald-300 transition hover:bg-emerald-400/20 disabled:opacity-50"
                        >
                          {busyId === r.id ? "…" : "اعتماد"}
                        </button>
                      )}
                      {r.status === "approved" && (
                        <button
                          onClick={() => void act(r, "pay")}
                          disabled={busyId === r.id}
                          className="min-h-10 rounded-xl border border-sovereign-gold/30 bg-sovereign-gold/10 px-4 text-[11px] font-black text-sovereign-gold transition hover:bg-sovereign-gold/20 disabled:opacity-50"
                        >
                          {busyId === r.id ? "…" : `صرف ${formatDZD(r.approvedAmount ?? 0)}`}
                        </button>
                      )}
                      {(r.status === "submitted" || r.status === "under_review") && (
                        <button
                          onClick={() => void act(r, "reject")}
                          disabled={busyId === r.id}
                          className="min-h-10 rounded-xl border border-red-400/30 bg-red-400/10 px-4 text-[11px] font-black text-red-300 transition hover:bg-red-400/20 disabled:opacity-50"
                        >
                          رفض
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
