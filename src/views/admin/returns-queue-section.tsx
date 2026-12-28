// ═══════════════════════════════════════════════════════════════
// قسم طابور المرتجعات (Phase J/J2) — عرض الإدارة:
// الطلبات المعلّقة + عدّادات الحالات + فلتر الحالة + اتخاذ القرار
// (قبول / رفض بسبب إلزامي / إكمال بعد القبول) — كل قرار CAS على
// الخادم عبر PATCH /api/admin/returns/[id] والمال لا يُلمَس هنا
// (تحرير الضمان يبقى على مساره المالي الخاص).
// قسم مستقل في المنسّق الرقيق AdminSections (system-view)، نمط
// insurance-claims-section نفسه حرفياً.
// ═══════════════════════════════════════════════════════════════

"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Undo2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { apiGet, apiSend } from "@/lib/api-client";
import { useStaffFetch } from "./use-staff-fetch";

interface AdminReturnRow {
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
  userName?: string | null;
  userEmail?: string | null;
}

type ReturnAction = "approve" | "reject" | "complete";

const RETURN_STATUS_FILTERS = [
  { value: "", label: "الكل" },
  { value: "pending", label: "قيد المراجعة" },
  { value: "approved", label: "مقبول" },
  { value: "rejected", label: "مرفوض" },
  { value: "completed", label: "مكتمل" },
];

const statusBadgeStyle: Record<string, string> = {
  pending: "border-amber-400/30 bg-amber-400/10 text-amber-300",
  approved: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
  rejected: "border-red-400/30 bg-red-400/10 text-red-300",
  completed: "border-emerald-400/40 bg-emerald-400/15 text-emerald-200",
};

export function ReturnsQueueSection({
  me,
  refreshKey,
}: {
  me: { id: string; role: string };
  refreshKey: number;
}) {
  const [rows, setRows] = useState<AdminReturnRow[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // سبب الرفض/ملاحظة القرار لكل صف
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [version, setVersion] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);

  useStaffFetch(
    me.role,
    async (alive) => {
      setLoading(true);
      apiGet<{
        returns?: AdminReturnRow[];
        counts?: Record<string, number>;
      }>(
        statusFilter
          ? `/api/returns?status=${encodeURIComponent(statusFilter)}`
          : "/api/returns"
      )
        .then((r) => {
          if (!alive()) return;
          if (!r.ok || !r.data) throw new Error(r.ok ? "لا بيانات" : r.error);
          setRows(r.data.returns ?? []);
          setCounts(r.data.counts ?? {});
          setError(null);
        })
        .catch((e) => {
          if (alive())
            setError(
              e instanceof Error && e.message
                ? e.message
                : "تعذّر تحميل طابور المرتجعات — حاول مجدداً"
            );
        })
        .finally(() => {
          if (alive()) setLoading(false);
        });
    },
    [refreshKey, version, statusFilter]
  );

  // تأكيد عابر يختفي بعد 4 ثوانٍ
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const act = async (row: AdminReturnRow, action: ReturnAction) => {
    const note = (notes[row.id] ?? "").trim();
    setError(null);
    if (action === "reject" && note.length < 3) {
      setError("سبب الرفض مطلوب — اكتبه في خانة الملاحظة بجانب الطلب أولاً");
      return;
    }
    setBusyId(row.id);
    try {
      const r = await apiSend<{ returnRequest?: { statusAr?: string } }>(
        `/api/admin/returns/${row.id}`,
        "PATCH",
        { action, ...(note ? { note } : {}) }
      );
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setNotice(
        action === "approve"
          ? "تم قبول طلب الإرجاع — المستأجر أُبلغ"
          : action === "complete"
            ? "تم إكمال الإرجاع وإغلاق الطلب"
            : "تم رفض طلب الإرجاع بسبب مكتوب — المستأجر أُبلغ"
      );
      setVersion((v) => v + 1);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section
      aria-label="طابور المرتجعات"
      className="rounded-[28px] border border-white/10 bg-sovereign-obsidian/60 p-5"
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-black text-white/80">
          <Undo2 className="h-4 w-4 text-sovereign-gold" />
          طابور المرتجعات
        </h3>
        <span className="rounded-full border border-sovereign-gold/30 bg-sovereign-gold/10 px-3 py-1 text-[10px] font-black text-sovereign-gold">
          قيد المراجعة: {counts.pending ?? 0}
        </span>
      </div>

      {/* فلتر الحالة — نفس عقد ?status= الخادمي حرفياً */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {RETURN_STATUS_FILTERS.map((f) => (
          <button
            key={f.value}
            onClick={() => setStatusFilter(f.value)}
            aria-pressed={statusFilter === f.value}
            className={
              statusFilter === f.value
                ? "min-h-8 rounded-full border border-sovereign-gold/40 bg-sovereign-gold/15 px-3 text-[10px] font-black text-sovereign-gold"
                : "min-h-8 rounded-full border border-white/10 bg-white/5 px-3 text-[10px] font-black text-white/50 transition hover:bg-white/10"
            }
          >
            {f.label}
          </button>
        ))}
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
          لا طلبات إرجاع — الطابور فارغ
        </p>
      ) : (
        <ul className="max-h-96 space-y-3 overflow-y-auto ps-1">
          {rows.map((r) => {
            const actionable = r.status === "pending" || r.status === "approved";
            return (
              <li
                key={r.id}
                className="rounded-2xl border border-white/5 bg-white/[0.02] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-black text-white/85">
                      {r.userName ?? "مستخدم"} — {r.reason ?? "—"} —{" "}
                      {r.productName ?? "منتج"}
                    </p>
                    <p className="truncate text-[11px] text-white/40">
                      مرجع الحجز: {r.bookingRef ?? "—"}
                      {r.description ? ` · ${r.description}` : ""}
                    </p>
                    <p className="mt-1 text-[11px] font-bold text-white/50">
                      الحالة: {r.statusAr}
                      {r.note ? ` — ${r.note}` : ""}
                    </p>
                  </div>
                  <span
                    className={
                      "shrink-0 rounded-full border px-3 py-0.5 text-[10px] font-black " +
                      (statusBadgeStyle[r.status] ??
                        "border-white/20 bg-white/5 text-white/60")
                    }
                  >
                    {r.statusAr}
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
                      aria-label={`ملاحظة قرار طلب الإرجاع ${r.id}`}
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      {r.status === "pending" && (
                        <button
                          onClick={() => void act(r, "approve")}
                          disabled={busyId === r.id}
                          className="min-h-10 rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-4 text-[11px] font-black text-emerald-300 transition hover:bg-emerald-400/20 disabled:opacity-50"
                        >
                          {busyId === r.id ? "…" : "قبول"}
                        </button>
                      )}
                      {r.status === "approved" && (
                        <button
                          onClick={() => void act(r, "complete")}
                          disabled={busyId === r.id}
                          className="min-h-10 rounded-xl border border-sovereign-gold/30 bg-sovereign-gold/10 px-4 text-[11px] font-black text-sovereign-gold transition hover:bg-sovereign-gold/20 disabled:opacity-50"
                        >
                          {busyId === r.id ? "…" : "إكمال الإرجاع"}
                        </button>
                      )}
                      {r.status === "pending" && (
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
