// ═══════════════════════════════════════════════════════════════
// قسم الإحصاءات الإدارية — نطاق نبض الحجوزات (stats) بمالكه الكامل:
// الجلب + حالة التحميل + الخطأ + البلاطات. قسم مستقل في المنسّق
// الرقيق AdminSections (system-view) — نطاق جديد يُلمس هنا حصراً.
// ═══════════════════════════════════════════════════════════════

"use client";

import { useEffect, useState } from "react";
import {
  Activity,
  AlertCircle,
  Banknote,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { apiGet } from "@/lib/api-client";
import { isStaff } from "@/lib/roles";
import { formatDZD } from "@/lib/payments/dzd";

export interface AdminBookingStats {
  totalBookings: number;
  byStatus: Record<string, number>;
  completedRevenue: number;
  pendingRevenue: number;
  activeRevenue: number;
  escrowHeld: number;
  activeVendors: number;
  thisMonthBookings: number;
  lastMonthBookings: number;
  growthPercent: number;
}

export function AdminStatsSection({
  me,
  refreshKey,
}: {
  me: { id: string; role: string };
  refreshKey: number;
}) {
  const [stats, setStats] = useState<AdminBookingStats | null>(null);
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
      apiGet<{ stats?: AdminBookingStats }>("/api/admin/bookings/stats")
        .then((s) => {
          if (!alive) return;
          if (!s.ok || !s.data) throw new Error(s.ok ? "لا بيانات" : s.error);
          setStats(s.data.stats ?? null);
          setError(null);
        })
        .catch((e) => {
          if (alive)
            setError(
              e instanceof Error && e.message
                ? e.message
                : "تعذّر تحميل إحصاءات النبض — حاول مجدداً"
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

  const statTiles = stats
    ? [
        { icon: ClipboardList, label: "إجمالي الحجوزات", value: String(stats.totalBookings), hint: "كل الحالات" },
        { icon: CalendarDays, label: "قيد الانتظار", value: String(stats.byStatus.pending ?? 0), hint: "بانتظار التأكيد" },
        { icon: CheckCircle2, label: "مكتملة", value: String(stats.byStatus.completed ?? 0), hint: "مِيثاق مُنجَز" },
        {
          icon: Activity,
          label: "جارية الآن",
          value: String((stats.byStatus.active ?? 0) + (stats.byStatus.confirmed ?? 0)),
          hint: "مؤكّدة + نشطة",
        },
        { icon: Banknote, label: "إيراد المكتمل", value: formatDZD(stats.completedRevenue), hint: "مبالغ محصّلة" },
        { icon: ShieldCheck, label: "ضمان محتجز", value: formatDZD(stats.escrowHeld), hint: "أموال في الضمان" },
      ]
    : [];

  return (
    <>
      {/* فاصل أقسام الإدارة + بلاطة النمو الشهري (بيانات هذا النطاق) */}
      <header className="flex items-center justify-between gap-4 border-t border-white/5 pt-6">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10">
            <ShieldCheck className="h-5 w-5 text-sovereign-gold" />
          </div>
          <div>
            <h2 className="text-lg font-black tracking-tight text-white">أقسام الإدارة</h2>
            <p className="text-[11px] font-bold text-white/40">
              {me.role === "admin"
                ? "وصول كامل — الأدوار والحسابات وطلبات السحب"
                : "وصول الطاقم — عرض دون تعديل"}
            </p>
          </div>
        </div>
        {stats && (
          <span className="hidden items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[10px] font-black text-white/50 sm:flex">
            <TrendingUp className="h-3 w-3 text-sovereign-gold" />
            هذا الشهر {stats.thisMonthBookings} · نمو {stats.growthPercent}%
          </span>
        )}
      </header>

      {error && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{error}</p>
        </div>
      )}

      {loading && <Skeleton className="h-28 rounded-[28px] bg-white/5" />}

      {!loading && stats && (
        <>
          {/* بطاقات إحصاء الحجوزات */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {statTiles.map((t) => (
              <div
                key={t.label}
                className="flex flex-col items-center gap-1.5 rounded-[24px] border border-white/10 bg-white/[0.03] p-4 text-center"
              >
                <t.icon className="h-4 w-4 text-sovereign-gold" />
                <span className="text-base font-black text-white">{t.value}</span>
                <span className="text-[10px] font-black text-white/40">{t.label}</span>
                <span className="text-[8px] font-bold text-white/25">{t.hint}</span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            {(
              [
                ["بائعون نشطون", String(stats.activeVendors)],
                ["إيراد معلّق", formatDZD(stats.pendingRevenue)],
                ["إيراد جارٍ", formatDZD(stats.activeRevenue)],
              ] as const
            ).map(([label, value]) => (
              <div
                key={label}
                className="rounded-2xl border border-white/10 bg-white/[0.03] p-3"
              >
                <p className="text-[9px] font-black uppercase tracking-[0.15em] text-white/35">
                  {label}
                </p>
                <p className="text-xs font-black text-white/85">{value}</p>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
