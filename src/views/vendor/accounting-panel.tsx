"use client";

// لوحة محاسبة البائع — انبثاق من vendor-view (نمط kyb-panel):
// عرض خالص من تقرير محسوب في الأب (بلا جلب ولا حالة).

import {
  Banknote,
  ClipboardList,
  Landmark,
  Lock,
  Percent,
  Repeat,
  Star,
  TrendingUp,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDZD } from "@/lib/payments/dzd";
import { GlassPanel } from "@/shared/components/sovereign/glass-panel";

export interface AccountingReport {
  generatedAt: string;
  vendor: { id: string; name: string; commissionRate: number };
  summary: {
    completedOrders: number;
    grossRevenue: number;
    netRevenue: number;
    commissionPaid: number;
    avgOrderValue: number;
    escrowHeldNow: number;
    inFlightOrders: number;
    pendingValue: number;
    recurringActiveCount: number;
    recurringProjectedRent: number;
  };
  monthly: { month: string; orders: number; gross: number; net: number; commission: number }[];
  topProducts: { name: string; orders: number; gross: number; net: number; commission: number }[];
  recentOrders: {
    id: string;
    productName: string | null;
    startDate: string | null;
    endDate: string | null;
    recurrence: string;
    gross: number;
    commission: number;
    net: number;
    feePayer: string | null;
  }[];
}

export function VendorAccounting({ report }: { report: AccountingReport }) {
  const { summary, monthly, topProducts, recentOrders, vendor } = report;

  const summaryCards = [
    {
      icon: TrendingUp,
      label: "صافي الأرباح",
      value: formatDZD(summary.netRevenue),
      gold: true,
    },
    { icon: Banknote, label: "إجمالي الإيرادات", value: formatDZD(summary.grossRevenue) },
    { icon: Percent, label: "عمولات المنصة", value: formatDZD(summary.commissionPaid) },
    { icon: ClipboardList, label: "متوسط قيمة الطلب", value: formatDZD(summary.avgOrderValue) },
    { icon: Lock, label: "ضمان محتجز حالياً", value: formatDZD(summary.escrowHeldNow) },
  ];

  return (
    <GlassPanel
      variant="obsidian"
      gradientBorder
      className="w-full rounded-[40px] border-sovereign-gold/25 bg-sovereign-obsidian/90"
    >
      <div className="space-y-5 p-6">
        {/* ── الترويسة ── */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-3 text-lg font-black text-white">
            <Landmark className="h-5 w-5 text-sovereign-gold" />
            المحاسبة — تقارير الأرباح
          </h2>
          <p className="text-[10px] font-bold text-white/35">
            {vendor.name} · عمولة المنصة {vendor.commissionRate}% · أُنشئ في{" "}
            {new Date(report.generatedAt).toLocaleString("ar-DZ")}
          </p>
        </div>

        {/* ── بطاقات الملخص (شبكة متجاوبة: 1 ← 2 ← 4 أعمدة) ── */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {summaryCards.map((s) => (
            <div
              key={s.label}
              className={cn(
                "flex flex-col items-center gap-1.5 rounded-[24px] border p-4 text-center",
                s.gold
                  ? "border-sovereign-gold/30 bg-sovereign-gold/5"
                  : "border-white/10 bg-white/[0.03]"
              )}
            >
              <s.icon className="h-4 w-4 text-sovereign-gold" />
              <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white/40">
                {s.label}
              </span>
              <span
                className={cn(
                  "text-sm font-black",
                  s.gold ? "text-sovereign-gold" : "text-white"
                )}
              >
                {s.value}
              </span>
            </div>
          ))}

          {/* الكراء المتكرر الجارِ — بطاقة تقدير الدورات القادمة (درس PayRent) */}
          {summary.recurringActiveCount > 0 && (
            <div className="flex flex-col items-center gap-1.5 rounded-[24px] border border-sovereign-gold/30 bg-sovereign-gold/5 p-4 text-center">
              <Repeat className="h-4 w-4 text-sovereign-gold" />
              <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white/40">
                كراء متكرر جارٍ
              </span>
              <span className="text-sm font-black text-white">
                {summary.recurringActiveCount} عقد
              </span>
              <span className="text-[9px] font-bold text-sovereign-gold/80">
                تقدير الكراء القادم {formatDZD(summary.recurringProjectedRent)}
              </span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* ── الشهري (آخر 12 شهراً) ── */}
          <div className="space-y-2">
            <h3 className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.15em] text-white/55">
              <TrendingUp className="h-3.5 w-3.5 text-sovereign-gold" />
              الأداء الشهري (12 شهراً)
            </h3>
            <div className="max-h-64 overflow-y-auto rounded-[24px] border border-white/10 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-sovereign-gold/30 [&::-webkit-scrollbar-track]:bg-transparent">
              <table className="w-full text-right text-[11px] font-bold">
                <thead className="sticky top-0 bg-sovereign-black text-[9px] font-black uppercase tracking-[0.15em] text-white/40">
                  <tr>
                    <th className="px-3 py-2">الشهر</th>
                    <th className="px-3 py-2">طلبات</th>
                    <th className="px-3 py-2">إيرادات</th>
                    <th className="px-3 py-2">صافٍ</th>
                  </tr>
                </thead>
                <tbody>
                  {monthly.map((m) => (
                    <tr key={m.month} className="border-t border-white/5">
                      <td dir="ltr" className="px-3 py-2 text-right text-white/55">
                        {m.month}
                      </td>
                      <td className="px-3 py-2 text-white/70">{m.orders || "—"}</td>
                      <td className="px-3 py-2 text-white/80">{formatDZD(m.gross)}</td>
                      <td className="px-3 py-2 font-black text-sovereign-gold">
                        {formatDZD(m.net)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* ── أعلى المنتجات ربحاً ── */}
          <div className="space-y-2">
            <h3 className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.15em] text-white/55">
              <Star className="h-3.5 w-3.5 text-sovereign-gold" />
              أعلى المنتجات ربحاً
            </h3>
            {topProducts.length === 0 ? (
              <p className="rounded-[24px] border border-white/10 bg-white/[0.03] p-6 text-center text-xs font-bold text-white/40">
                لا مبيعات مكتملة بعد — ستظهر المنتجات الأعلى صافياً هنا بعد أول تحرير ضمان.
              </p>
            ) : (
              <ul className="max-h-64 space-y-2 overflow-y-auto [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-sovereign-gold/30 [&::-webkit-scrollbar-track]:bg-transparent" role="list">
                {topProducts.map((p, i) => (
                  <li
                    key={`${p.name}-${i}`}
                    className="flex items-center justify-between gap-3 rounded-[20px] border border-white/10 bg-white/[0.03] p-3 text-[11px]"
                  >
                    <p className="truncate font-black text-white/85" title={p.name}>
                      {p.name}
                    </p>
                    <p className="shrink-0 font-bold text-white/40">
                      {p.orders} طلب ·{" "}
                      <span className="font-black text-sovereign-gold">
                        {formatDZD(p.net)}
                      </span>
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* ── آخر الطلبات المكتملة ── */}
        <div className="space-y-2">
          <h3 className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.15em] text-white/55">
            <ClipboardList className="h-3.5 w-3.5 text-sovereign-gold" />
            آخر الطلبات المكتملة ({recentOrders.length})
          </h3>
          {recentOrders.length === 0 ? (
            <p className="rounded-[24px] border border-white/10 bg-white/[0.03] p-6 text-center text-xs font-bold text-white/40">
              لا طلبات مكتملة بعد — تُحتسب الأرباح عند تحرير الضمان (مادة 17).
            </p>
          ) : (
            <div className="max-h-64 overflow-y-auto rounded-[24px] border border-white/10 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-sovereign-gold/30 [&::-webkit-scrollbar-track]:bg-transparent">
              <table className="w-full text-right text-[11px] font-bold">
                <thead className="sticky top-0 bg-sovereign-black text-[9px] font-black uppercase tracking-[0.15em] text-white/40">
                  <tr>
                    <th className="px-3 py-2">المنتج</th>
                    <th className="px-3 py-2">الفترة</th>
                    <th className="px-3 py-2">الإجمالي</th>
                    <th className="px-3 py-2">الصافي</th>
                    <th className="px-3 py-2">النوع</th>
                  </tr>
                </thead>
                <tbody>
                  {recentOrders.map((o) => (
                    <tr key={o.id} className="border-t border-white/5">
                      <td className="max-w-32 truncate px-3 py-2 font-black text-white/85" title={o.productName ?? undefined}>
                        {o.productName ?? "منتج"}
                      </td>
                      <td dir="ltr" className="px-3 py-2 text-right text-white/50">
                        {o.startDate ?? "—"} ← {o.endDate ?? "—"}
                      </td>
                      <td className="px-3 py-2 text-white/80">{formatDZD(o.gross)}</td>
                      <td className="px-3 py-2 font-black text-sovereign-gold">
                        {formatDZD(o.net)}
                      </td>
                      <td className="px-3 py-2">
                        {o.recurrence && o.recurrence !== "none" ? (
                          <span className="flex w-fit items-center gap-1 rounded-full border border-sovereign-gold/40 bg-sovereign-gold/10 px-2 py-0.5 text-[9px] font-black text-sovereign-gold">
                            <Repeat className="h-2.5 w-2.5" />
                            متكرر
                          </span>
                        ) : (
                          <span className="rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[9px] font-black text-white/45">
                            عادي
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </GlassPanel>
  );
}


/* ══ وحدة سحب الأرباح — مُستخرجة (المحرك المالي للبائع) ══════
 * الرصيد المتاح + نموذج طلب سحب جديد + سجل الطلبات؛ جلب مستقل يُعاد عند refreshKey.
 * ════════════════════════════════════════════════════════════════════════ */
