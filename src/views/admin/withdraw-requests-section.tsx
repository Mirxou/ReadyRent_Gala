// ═══════════════════════════════════════════════════════════════
// قسم طابور تنفيذ سحب المحفظة (Phase E/E2) — عرض المحاسبة:
// المبالغ المخصومة وغير المنفّذة + اتخاذ القرار (approve / mark_paid
// بمرجع حوالة / reject بسبب — الرفض يُرجِع المبلغ للمحفظة على الخادم).
// قسم مستقل في المنسّق الرقيق AdminSections (system-view)، نمط
// admin-payouts-section نفسه.
// ═══════════════════════════════════════════════════════════════

"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, ArrowUpRight } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDZD } from "@/lib/dzd";
import { apiGet, apiSend } from "@/lib/api-client";
import { useStaffFetch } from "./use-staff-fetch";
import { cn } from "@/lib/utils";

interface AdminWithdrawRow {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  amount: number;
  method: string;
  methodLabelAr: string;
  accountName: string | null;
  accountNumber: string | null;
  status: string;
  statusLabelAr: string;
  adminNote: string | null;
  transferRef: string | null;
  withdrawDeadline: string;
  createdAt: string;
}

export function WithdrawRequestsSection({
  me,
  refreshKey,
}: {
  me: { id: string; role: string };
  refreshKey: number;
}) {
  const [rows, setRows] = useState<AdminWithdrawRow[]>([]);
  const [openCommitted, setOpenCommitted] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // مدخلات القرار لكل صف: مرجع الحوالة (mark_paid) أو السبب (reject)
  const [refs, setRefs] = useState<Record<string, string>>({});
  const [version, setVersion] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);

  useStaffFetch(
    me.role,
    async (alive) => {
      setLoading(true);
      apiGet<{ requests?: AdminWithdrawRow[]; openCommitted?: number }>(
        "/api/admin/withdraw-requests"
      )
        .then((r) => {
          if (!alive()) return;
          if (!r.ok || !r.data) throw new Error(r.ok ? "لا بيانات" : r.error);
          setRows(r.data.requests ?? []);
          setOpenCommitted(r.data.openCommitted ?? 0);
          setError(null);
        })
        .catch((e) => {
          if (alive())
            setError(
              e instanceof Error && e.message
                ? e.message
                : "تعذّر تحميل طابور السحب — حاول مجدداً"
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

  const act = async (id: string, action: "approve" | "reject" | "mark_paid") => {
    const value = (refs[id] ?? "").trim();
    if (action === "reject" && value.length < 3) {
      setError("سبب الرفض مطلوب — اكتبه في خانة الإدخال بجانب الطلب أولاً");
      return;
    }
    if (action === "mark_paid" && value.length < 3) {
      setError("مرجع الحوالة مطلوب لتوثيق الدفع");
      return;
    }
    setBusyId(id);
    setError(null);
    try {
      const r = await apiSend<unknown>(`/api/admin/withdraw-requests/${id}`, "PATCH", {
        action,
        ...(action === "mark_paid" ? { transferRef: value } : {}),
        ...(action === "reject" ? { note: value } : {}),
      });
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setNotice(
        action === "approve"
          ? "تمت الموافقة على طلب السحب"
          : action === "mark_paid"
            ? "تم توثيق الحوالة — أُخطر صاحب الطلب بالمرجع"
            : "تم رفض الطلب وإرجاع المبلغ إلى محفظة صاحبه"
      );
      setVersion((v) => v + 1);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section
      aria-label="طابور تنفيذ سحب المحفظة"
      className="rounded-[28px] border border-white/10 bg-sovereign-obsidian/60 p-5"
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-black text-white/80">
          <ArrowUpRight className="h-4 w-4 text-sovereign-gold" />
          طابور تنفيذ سحب المحفظة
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
          لا طلبات سحب معلقة — الطابور فارغ
        </p>
      ) : (
        <ul className="max-h-96 space-y-3 overflow-y-auto ps-1">
          {rows.map((r) => {
            const open = r.status === "pending" || r.status === "approved";
            return (
              <li
                key={r.id}
                className="rounded-2xl border border-white/5 bg-white/[0.02] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-black text-white/85">
                      {r.userName} — {r.methodLabelAr}
                    </p>
                    <p className="truncate text-[11px] text-white/40" dir="ltr">
                      {r.accountNumber ? `…${r.accountNumber.slice(-4)}` : "—"} · {r.userEmail}
                    </p>
                    <p className="mt-1 text-[11px] font-bold text-white/50">
                      الحالة: {r.statusLabelAr}
                      {r.transferRef ? ` — مرجع: ${r.transferRef}` : ""}
                      {r.adminNote ? ` — ${r.adminNote}` : ""}
                    </p>
                  </div>
                  <span className="shrink-0 text-sm font-black text-sovereign-gold" dir="ltr">
                    {formatDZD(r.amount)}
                  </span>
                </div>

                {open && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <input
                      value={refs[r.id] ?? ""}
                      onChange={(e) =>
                        setRefs((prev) => ({ ...prev, [r.id]: e.target.value }))
                      }
                      placeholder="مرجع الحوالة (mark_paid) أو سبب الرفض (reject)"
                      className="h-10 min-w-56 flex-1 rounded-xl border border-white/10 bg-white/5 px-3 text-[11px] text-white placeholder:text-white/25"
                      aria-label={`إدخال قرار الطلب ${r.id}`}
                    />
                    {r.status === "pending" && (
                      <button
                        onClick={() => void act(r.id, "approve")}
                        disabled={busyId === r.id}
                        className="min-h-10 rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-4 text-[11px] font-black text-emerald-300 transition hover:bg-emerald-400/20 disabled:opacity-50"
                      >
                        اعتماد
                      </button>
                    )}
                    <button
                      onClick={() => void act(r.id, "mark_paid")}
                      disabled={busyId === r.id}
                      className={cn(
                        "min-h-10 rounded-xl border border-sovereign-gold/30 bg-sovereign-gold/10 px-4 text-[11px] font-black text-sovereign-gold transition hover:bg-sovereign-gold/20 disabled:opacity-50"
                      )}
                    >
                      {busyId === r.id ? "…" : "تم التحويل"}
                    </button>
                    <button
                      onClick={() => void act(r.id, "reject")}
                      disabled={busyId === r.id}
                      className="min-h-10 rounded-xl border border-red-400/30 bg-red-400/10 px-4 text-[11px] font-black text-red-300 transition hover:bg-red-400/20 disabled:opacity-50"
                    >
                      رفض وإرجاع
                    </button>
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
