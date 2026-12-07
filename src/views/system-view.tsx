"use client";

import React, { useEffect, useState } from "react";
import {
  Activity,
  TrendingUp,
  Database,
  Globe,
  Users,
  ShoppingBag,
  CalendarDays,
  Scale,
  ShieldCheck,
  Building2,
  AlertCircle,
  History,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { GlassPanel } from "@/shared/components/sovereign/glass-panel";
import { SovereignRadar } from "@/shared/components/sovereign/sovereign-radar";
import type { AuditEntry, RevenueEntry, SystemStats } from "./types";
import { formatDZD } from "./types";

interface SystemData {
  stats: SystemStats;
  revenue: RevenueEntry[];
  audit: AuditEntry[];
}

const SOURCE_LABELS: Record<string, string> = {
  commission: "عمولة حجز",
  subscription: "اشتراك مميز",
  insurance: "تأمين سيادي",
};

/** نبض النظام: صحة المنصة + الإيرادات + سجل التدقيق. */
export function SystemView({ refreshKey }: { refreshKey: number }) {
  const [data, setData] = useState<SystemData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/system?audit=1")
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setData(json);
        setError(null);
      })
      .catch(() => setError("تعذّر جسّ النبض — حاول مجدداً"))
      .finally(() => setLoading(false));
  }, [refreshKey]);

  const stats = data?.stats;

  const tiles = stats
    ? [
        { icon: Users, label: "الأعضاء", value: stats.users, hint: "أعضاء نشطون" },
        { icon: ShoppingBag, label: "المنتجات", value: stats.products, hint: "قطع موثّقة" },
        { icon: CalendarDays, label: "الحجوزات", value: stats.bookings, hint: "ميثاق مبرم" },
        { icon: Scale, label: "النزاعات", value: stats.disputes, hint: "ملفات عدالة" },
        { icon: ShieldCheck, label: "التزكيات", value: stats.vouches, hint: "ثقة مجتمعية" },
        { icon: Building2, label: "الفروع", value: stats.branches, hint: "فروع سيادية" },
      ]
    : [];

  return (
    <section aria-label="نبض النظام" className="w-full max-w-4xl space-y-6">
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10">
            <Activity className="h-5 w-5 animate-pulse text-sovereign-gold" />
          </div>
          <div>
            <h2 className="text-lg font-black tracking-tight text-white">نبض النظام</h2>
            <p className="text-[11px] font-bold text-white/40">
              صحة المنصة الحية والإيرادات وسجل التدقيق
            </p>
          </div>
        </div>
        <span className="flex items-center gap-2 rounded-full border border-green-500/20 bg-green-500/10 px-3 py-1.5 text-[10px] font-black text-green-400">
          <Globe className="h-3 w-3" />
          {stats?.uptimeLabel ?? "جارٍ الفحص..."}
        </span>
      </header>

      {error && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{error}</p>
        </div>
      )}

      {loading && (
        <div className="space-y-5">
          <Skeleton className="h-28 rounded-[28px] bg-white/5" />
          <Skeleton className="h-56 rounded-[32px] bg-white/5" />
        </div>
      )}

      {!loading && stats && (
        <>
          {/* بلاطات الإحصاء */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {tiles.map((t) => (
              <div
                key={t.label}
                className="flex flex-col items-center gap-1.5 rounded-[24px] border border-white/10 bg-white/[0.03] p-4 text-center"
              >
                <t.icon className="h-4 w-4 text-sovereign-gold" />
                <span className="text-xl font-black text-white">{t.value}</span>
                <span className="text-[10px] font-black text-white/40">{t.label}</span>
                <span className="text-[8px] font-bold text-white/25">{t.hint}</span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
            {/* الرادار السيادي */}
            <GlassPanel
              variant="obsidian"
              gradientBorder
              className="flex flex-col items-center gap-4 rounded-[32px] p-6 lg:col-span-2"
            >
              <SovereignRadar className="w-full max-w-[240px]" />
              <p className="text-center text-[10px] font-black uppercase tracking-[0.25em] text-white/35">
                <Database className="ml-1 inline h-3 w-3" />
                عقد النزاهة الموزعة
              </p>
            </GlassPanel>

            {/* الإيرادات */}
            <GlassPanel
              variant="obsidian"
              gradientBorder
              className="rounded-[32px] p-6 lg:col-span-3"
            >
              <div className="mb-4 flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-sm font-black text-white">
                  <TrendingUp className="h-4 w-4 text-sovereign-gold" />
                  دفتر الإيرادات السيادي
                </h3>
                <span className="text-sm font-black text-sovereign-gold">
                  {formatDZD(stats.totalRevenue)}
                </span>
              </div>

              <div className="mb-5 grid grid-cols-3 gap-2 text-center">
                {(
                  [
                    ["عمولات", stats.revenueBySource.commission],
                    ["اشتراكات", stats.revenueBySource.subscription],
                    ["تأمين", stats.revenueBySource.insurance],
                  ] as const
                ).map(([label, amount]) => (
                  <div
                    key={label}
                    className="rounded-2xl border border-white/10 bg-white/[0.03] p-3"
                  >
                    <p className="text-[9px] font-black uppercase tracking-[0.15em] text-white/35">
                      {label}
                    </p>
                    <p className="text-xs font-black text-white/85">
                      {formatDZD(amount)}
                    </p>
                  </div>
                ))}
              </div>

              <ol className="max-h-56 space-y-2 overflow-y-auto pr-1">
                {data?.revenue.map((r) => (
                  <li
                    key={r.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-white/[0.02] px-4 py-2.5"
                  >
                    <div className="space-y-0.5 text-right">
                      <p className="text-[11px] font-black text-white/75">
                        {SOURCE_LABELS[r.source] ?? r.source}
                        {r.rate ? (
                          <span className="text-white/30"> ({(r.rate * 100).toFixed(0)}%)</span>
                        ) : null}
                      </p>
                      <p dir="ltr" className="text-[9px] font-mono text-white/25">
                        {new Date(r.createdAt).toLocaleDateString("ar-DZ")}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs font-black text-sovereign-gold">
                      +{formatDZD(r.amount)}
                    </span>
                  </li>
                ))}
              </ol>
            </GlassPanel>
          </div>

          {/* سجل التدقيق */}
          <GlassPanel variant="obsidian" gradientBorder className="rounded-[32px] p-6">
            <h3 className="mb-4 flex items-center gap-2 text-sm font-black text-white">
              <History className="h-4 w-4 text-sovereign-gold" />
              سجل التدقيق السيادي
            </h3>
            {data && data.audit.length > 0 ? (
              <ol className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {data.audit.map((a) => (
                  <li
                    key={a.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-white/[0.02] px-4 py-2.5"
                  >
                    <p className="text-[11px] font-bold text-white/70">{a.action}</p>
                    <p dir="ltr" className="shrink-0 text-[9px] font-mono text-white/25">
                      {new Date(a.createdAt).toLocaleString("ar-DZ")}
                    </p>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-center text-[11px] font-bold text-white/35">
                لا نشاط مُسجّل بعد في سجل التدقيق
              </p>
            )}
          </GlassPanel>
        </>
      )}
    </section>
  );
}
