// ═══════════════════════════════════════════════════════════════
// STANDARD — مساعدو التاريخ المشتركة (المصدر الوحيد)
// كانت اليوم موجودة بأربع صيغ متضاربة (todayISO ×2 بدلالات UTC،
// dayKey ×2 منسوخة حرفياً بتقويم الجزائر) — توحيد هنا.
// ═══════════════════════════════════════════════════════════════

import { shiftDate } from "@/lib/payments/escrow";

/** تاريخ اليوم (أو المُزاح بعدد أيام) بصيغة YYYY-MM-DD — UTC آمن.
 *  نفس دلالات shiftDate التقويمية: الخانات الحوارية والتقارير
 *  تعرض التاريخ التقويمي بلا هجرة ليلية بين المناطق. */
export function todayISO(offset = 0): string {
  return shiftDate(new Date().toISOString().slice(0, 10), offset);
}

/** VICTORY-V2: مفتاح اليوم بتقويم العمل (Africa/Algiers) بدل UTC —
 *  إيراد الليل لا يهاجر إلى يوم التقرير السابق (درس المناطق الزمنية).
 *  تقويم الجزائر UTC+1 بلا توقيت صيفي — ثابت على مدار العام. */
export function algiersDayKey(d: Date): string {
  return d.toLocaleDateString("en-CA", { timeZone: "Africa/Algiers" });
}
