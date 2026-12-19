// ═══════════════════════════════════════════════════════════════
// STANDARD — رياضيات الضمان (نقل حرفي من lib/escrow.ts القديم)
// دوال خالصة بلا I/O — المصدر الوحيد لكل رقم دج يطبعه نظام الضمان.
// ═══════════════════════════════════════════════════════════════

/** رسوم التأخير اليومية = 30% من السعر اليومي للمنتج. */
export const LATE_FEE_DAILY_RATE = 0.3;

// ── الكراء المتكرر (درس PayRent) — أوضاع أسبوعية/شهرية في محرك الحجز ──
/** طول الدورة بالأيام لكل وضع تكرار. */
export const RECURRENCE_CYCLE_DAYS: Record<"weekly" | "monthly", number> = {
  weekly: 7,
  monthly: 30,
};
export const MAX_CYCLES = 12;

/** إزاحة تاريخ YYYY-MM-DD بعدد أيام (حساب تقويمي UTC آمن). */
export function shiftDate(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * قاعدة الوديعة السيادية: وديعة صريحة للمنتج تَغلب؛ وإلا 30% من
 * أساس الكراء — نفس الـ 30% الذي يسميه النظام القديم «نظام الثقة السيادي».
 * رقم واحد، قاعدة واحدة، في كل مكان.
 */
export const SOVEREIGN_DEPOSIT_RATE = 0.3;

export function computeDepositHeld(
  productDepositAmount: number | null | undefined,
  rentalBasis: number
): number {
  const explicit = Math.round(Math.max(0, productDepositAmount ?? 0));
  if (explicit > 0) return explicit;
  return Math.ceil(Math.max(0, rentalBasis) * SOVEREIGN_DEPOSIT_RATE);
}

export interface QuoteBreakdown {
  rentalTotal: number; // السعر اليومي × الأيام
  depositAmount: number; // محتجزة، ليست مُكتسبة
  grandTotal: number; // ما يدفعه الزبون فعلياً الآن
}

/** عدد الأيام — مطابق للقديم: ceil(الفرق/يوم) بحد أدنى يوم واحد. */
export function countDays(start: Date, end: Date): number {
  const ms = end.getTime() - start.getTime();
  return Math.max(1, Math.ceil(ms / 86_400_000));
}

export function quoteBreakdown(
  pricePerDay: number,
  days: number,
  depositAmount: number
): QuoteBreakdown {
  const rentalTotal = pricePerDay * days;
  const deposit = Math.max(0, Math.round(depositAmount));
  return {
    rentalTotal,
    depositAmount: deposit,
    grandTotal: rentalTotal + deposit,
  };
}

/** رسوم التأخير اليومية مجمّدة من السعر اليومي عند الالتقاط. */
export function computeLateFeePerDay(pricePerDay: number): number {
  return Math.round(Math.max(0, pricePerDay) * LATE_FEE_DAILY_RATE);
}

/** رسوم التأخير المتراكمة — مسقفة بسقف الوديعة المحتجزة فعلاً. */
export function computeAccruedLateFee(
  daysLate: number,
  lateFeePerDay: number,
  depositHeld: number
): number {
  if (daysLate <= 0 || lateFeePerDay <= 0) return 0;
  const raw = daysLate * lateFeePerDay;
  return Math.min(raw, Math.max(0, depositHeld));
}

/** الوديعة المُستردّة = المحتجزة − رسوم التأخير الممتصة (لا سالب). */
export function computeDepositReturn(depositHeld: number, lateFee: number): number {
  return Math.max(0, depositHeld - Math.max(0, lateFee));
}

/**
 * سياسة الإلغاء (القديمة حرفياً): ≥48 ساعة = 100%، ≥24 = 50%، أقل = 0%.
 */
export function computeRefundPolicy(
  startDate: string | null,
  totalPrice: number
): { refundPercent: number; refundAmount: number; canCancel: boolean } {
  if (!startDate) {
    return { refundPercent: 100, refundAmount: totalPrice, canCancel: true };
  }
  const hoursUntilStart =
    (new Date(startDate).getTime() - Date.now()) / (1000 * 60 * 60);
  if (hoursUntilStart <= 0) {
    return { refundPercent: 0, refundAmount: 0, canCancel: false };
  }
  if (hoursUntilStart >= 48) {
    return { refundPercent: 100, refundAmount: totalPrice, canCancel: true };
  }
  if (hoursUntilStart >= 24) {
    return { refundPercent: 50, refundAmount: Math.floor(totalPrice / 2), canCancel: true };
  }
  return { refundPercent: 0, refundAmount: 0, canCancel: true };
}

/**
 * تنسيق مبلغ بالدينار الجزائري — إعادة تصدير من المصدر الوحيد
 * lib/dzd.ts (كانت هنا نسخة fr-DZ بينما واجهة UI نسخة ar-DZ → سلوك منحرف).
 */
export { formatDZD } from './dzd';

// ── رياضيات عمولة الخدمة («من يدفع الرسوم» — درس RentSpree) ──
// كانت موزّعة على 3 نسخ (booking-core ×2 + booking-create) بصيَغ متطابقة؛
// الآن المصدر الوحيد هنا (دوال خالصة).

/** من يتحمّل رسوم الخدمة. */
export type FeePayer = "vendor" | "renter" | "split";

/** توحيد قيمة feePayer القادمة من العميل — الافتراضي التاريخي: المؤجر. */
export function normalizeFeePayer(value: unknown): FeePayer {
  return value === "renter" || value === "split" ? value : "vendor";
}

/** نسبة العمولة الفعّالة: نسبة البائع إن وُجدت وإلا 10% (الافتراضي التاريخي). */
export function effectiveCommissionRate(commissionRate: number | null | undefined): number {
  return commissionRate ?? 10;
}

/** رسوم الخدمة على مبلغ الكراء: round(rent × rate / 100). */
export function computeServiceFee(rentAmount: number, commissionRate: number | null | undefined): number {
  return Math.round((rentAmount * effectiveCommissionRate(commissionRate)) / 100);
}

/** حصة المستأجر المحصَّلة وقت السداد: كاملة / مناصفة / صفر. */
export function renterFeeShareOf(feePayer: FeePayer, serviceFee: number): number {
  return feePayer === "renter"
    ? serviceFee
    : feePayer === "split"
      ? Math.round(serviceFee / 2)
      : 0;
}

/** حصة المنصة المقتطعة من المؤجر وقت التحرير (ما لم يُحصَّل مسبقاً). */
export function vendorCommissionDue(feePayer: FeePayer, fullCommission: number): number {
  return feePayer === "renter"
    ? 0
    : feePayer === "split"
      ? fullCommission - Math.round(fullCommission / 2)
      : fullCommission;
}
