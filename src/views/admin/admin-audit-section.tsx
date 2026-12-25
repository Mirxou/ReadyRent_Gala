// ═══════════════════════════════════════════════════════════════
// قسم التدقيق الإداري — نطاقا السجل والحجوزات (قراءة فقط) بمالكهما
// الكامل: الجلبان المستقلان + حالة التحميل + الخطأ + اللوحتان.
// قسم مستقل في المنسّق الرقيق AdminSections (system-view).
// ═══════════════════════════════════════════════════════════════

"use client";

import { useEffect, useState } from "react";
import { AlertCircle } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { apiGet } from "@/lib/api-client";
import { isStaff } from "@/lib/roles";
import { AdminLogRow, LogsPanel } from "./logs-panel";
import { AdminBookingRow, BookingsPanel } from "./bookings-panel";

export function AdminAuditSection({
  me,
  refreshKey,
}: {
  me: { id: string; role: string };
  refreshKey: number;
}) {
  const [logs, setLogs] = useState<AdminLogRow[]>([]);
  const [bookings, setBookings] = useState<AdminBookingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const urlDeps = [me, refreshKey] as const;
  useEffect(() => {
    if (!isStaff(urlDeps[0].role)) return;
    let alive = true;
    const run = async () => {
      await Promise.resolve();
      if (!alive) return;
      setLoading(true);
      Promise.all([
        apiGet<{ logs?: AdminLogRow[] }>("/api/admin/activity-logs"),
        apiGet<{ bookings?: AdminBookingRow[] }>("/api/admin/bookings"),
      ])
        .then(([l, b]) => {
          if (!alive) return;
          if (!l.ok || !b.ok) {
            const worst = [l, b].find((r) => !r.ok)!;
            throw new Error(worst.ok ? "تعذّر تحميل سجل التدقيق" : worst.error);
          }
          setLogs(l.data?.logs ?? []);
          setBookings(b.data?.bookings ?? []);
          setError(null);
        })
        .catch((e) => {
          if (alive)
            setError(
              e instanceof Error && e.message
                ? e.message
                : "تعذّر تحميل سجل التدقيق — حاول مجدداً"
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

  return (
    <>
      {error && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{error}</p>
        </div>
      )}

      {loading ? (
        <Skeleton className="h-56 rounded-[32px] bg-white/5" />
      ) : (
        <>
          <LogsPanel logs={logs} />
          <BookingsPanel bookings={bookings} />
        </>
      )}
    </>
  );
}
