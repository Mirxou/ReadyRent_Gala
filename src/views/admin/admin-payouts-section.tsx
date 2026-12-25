// ═══════════════════════════════════════════════════════════════
// قسم طلبات السحب الإداري — نطاق payouts بمالكه الكامل: الجلب + النسخة
// + الانشغال + الملاحظات + payoutAction (آلة الحالات) + الإشعار العابر.
// قسم مستقل في المنسّق الرقيق AdminSections (system-view).
// ═══════════════════════════════════════════════════════════════

"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { apiGet, apiSend } from "@/lib/api-client";
import { isStaff } from "@/lib/roles";
import { AdminPayoutRow, PayoutsPanel } from "./payouts-panel";

export function AdminPayoutsSection({
  me,
  refreshKey,
}: {
  me: { id: string; role: string };
  refreshKey: number;
}) {
  const [payouts, setPayouts] = useState<AdminPayoutRow[]>([]);
  const [payoutsPending, setPayoutsPending] = useState({ count: 0, amount: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [payoutNotes, setPayoutNotes] = useState<Record<string, string>>({});
  const [payoutsVersion, setPayoutsVersion] = useState(0);
  const [busyPayoutId, setBusyPayoutId] = useState<string | null>(null);

  const urlDeps = [me, refreshKey, payoutsVersion] as const;
  useEffect(() => {
    if (!isStaff(urlDeps[0].role)) return;
    let alive = true;
    const run = async () => {
      await Promise.resolve();
      if (!alive) return;
      setLoading(true);
      apiGet<{
        requests?: AdminPayoutRow[];
        pendingCount?: number;
        pendingAmount?: number;
      }>("/api/admin/payout-requests")
        .then((p) => {
          if (!alive) return;
          if (!p.ok || !p.data) throw new Error(p.ok ? "لا بيانات" : p.error);
          setPayouts(p.data.requests ?? []);
          setPayoutsPending({
            count: p.data.pendingCount ?? 0,
            amount: p.data.pendingAmount ?? 0,
          });
          setError(null);
        })
        .catch((e) => {
          if (alive)
            setError(
              e instanceof Error && e.message
                ? e.message
                : "تعذّر تحميل طلبات السحب — حاول مجدداً"
            );
        })
        .finally(() => {
          if (alive) setLoading(false);
        });
    };
    void run();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, urlDeps);

  // ── تأكيد عابر يختفي بعد 4 ثوانٍ ──
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  // ── إجراء طلب سحب (موافقة/رفض) وفق آلة الحالات ──
  const payoutAction = async (id: string, action: "approve" | "reject") => {
    const note = (payoutNotes[id] ?? "").trim();
    if (action === "reject" && note.length < 3) {
      setError("سبب الرفض مطلوب — اكتبه في خانة الملاحظة بجانب الطلب أولاً");
      return;
    }
    setBusyPayoutId(id);
    setError(null);
    try {
      const r = await apiSend<unknown>(`/api/admin/payout-requests/${id}`, "PATCH", {
        action,
        note,
      });
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setNotice(
        action === "approve"
          ? "تمت الموافقة على طلب السحب — أُخطر صاحبه"
          : "تم رفض طلب السحب — أُخطر صاحبه بالسبب"
      );
      setPayoutsVersion((v) => v + 1);
    } finally {
      setBusyPayoutId(null);
    }
  };

  return (
    <>
      {error && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{error}</p>
        </div>
      )}

      {notice && (
        <div className="flex items-center gap-3 rounded-2xl border border-green-500/30 bg-green-500/10 p-4">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-green-400" />
          <p className="text-xs font-bold text-green-300">{notice}</p>
        </div>
      )}

      {loading ? (
        <Skeleton className="h-48 rounded-[32px] bg-white/5" />
      ) : (
        <PayoutsPanel
          payouts={payouts}
          payoutsPending={payoutsPending}
          payoutNotes={payoutNotes}
          onNoteChange={(id, value) =>
            setPayoutNotes((prev) => ({ ...prev, [id]: value }))
          }
          isAdmin={me.role === "admin"}
          busyPayoutId={busyPayoutId}
          onAction={payoutAction}
        />
      )}
    </>
  );
}
