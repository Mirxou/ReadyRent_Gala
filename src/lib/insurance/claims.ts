// ═══════════════════════════════════════════════════════════════
// STANDARD — آلة حالات مطالبة التأمين + حساب سقف التغطية
// (المصدر الوحيد للحقيقة — Phase H/H2)
// دوال خالصة بلا I/O ولا استيرادات — تُختبر بالمللي ثانية
// (نمط src/lib/bookings/state-machines.ts حرفياً).
//
// دورة الحياة (المصدر الوحيد):
//   submitted    → under_review | rejected
//   under_review → approved | rejected
//   approved     → paid                      (المال يتحرك هنا فقط)
//   rejected/paid → حالات نهائية بلا مخرج
//
// قواعد المال غير القابلة للتفاوض:
//   • الحركة الوحيدة: credit للمحفظة عند paid — postMoneyEvent داخل
//     معاملة المسار، مع قيد إيراد سالب على PlatformRevenue (truth & loss).
//   • المبلغ المعتمد (approvedAmount) ≤ سقف التغطية المثبت
//     (computeClaimCap) — أي رقم آخر يُرفض قبل لمس المعاملة.
//   • مطالبة نشطة واحدة لكل حجز — بوابة CAS على Booking.hasOpenClaim
//     (نمط شراء التأمين CAS نفسه)؛ الحالات النهائية تحرّر الحجز.
// ═══════════════════════════════════════════════════════════════

/** كل حالات المطالبة القانونية — لا حالة خارج هذه القائمة. */
export const CLAIM_STATUSES = [
  "submitted",
  "under_review",
  "approved",
  "rejected",
  "paid",
] as const;

export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

/**
 * الحالات النشطة — تسدّ تقديم مطالبة جديدة على ذات الحجز
 * (بوابة CAS على Booking.hasOpenClaim).
 */
export const ACTIVE_CLAIM_STATUSES: readonly ClaimStatus[] = [
  "submitted",
  "under_review",
  "approved",
];

/** الحالات النهائية — تحرّر الحجز وسمح بإعادة التقديم. */
export const TERMINAL_CLAIM_STATUSES: readonly ClaimStatus[] = [
  "rejected",
  "paid",
];

/**
 * جدول الانتقالات القانوني — المصدر الوحيد.
 * approve يُثبّت approvedAmount فقط (بلا مال)؛ paid هو لحظة الحركة الوحيدة.
 */
export const CLAIM_TRANSITIONS: Record<ClaimStatus, readonly ClaimStatus[]> = {
  submitted: ["under_review", "rejected"],
  under_review: ["approved", "rejected"],
  approved: ["paid"],
  rejected: [],
  paid: [],
};

/** هل الانتقال from → to قانوني؟ (حارس خالص للاستهلاك في المسارات) */
export function canTransitionClaim(from: string, to: string): boolean {
  const targets = CLAIM_TRANSITIONS[from as ClaimStatus];
  return Array.isArray(targets) && (targets as readonly string[]).includes(to);
}

/** أسباب المطالبة القانونية — لا سبب خارج هذه القائمة. */
export const CLAIM_REASONS = ["damage", "loss", "theft", "other"] as const;

export type ClaimReason = (typeof CLAIM_REASONS)[number];

/** تسميات الحالات بالعربية — للعرض في الواجهة وطابور الإدارة. */
export const CLAIM_STATUS_LABELS_AR: Record<ClaimStatus, string> = {
  submitted: "مقدَّمة",
  under_review: "تحت المراجعة",
  approved: "معتمدة",
  rejected: "مرفوضة",
  paid: "تم الصرف",
};

/** تسميات الأسباب بالعربية. */
export const CLAIM_REASON_LABELS_AR: Record<ClaimReason, string> = {
  damage: "تلف",
  loss: "فقدان",
  theft: "سرقة",
  other: "أخرى",
};

/** حارس المبلغ المالي: دج صحيح موجب حصراً (نفس عقد postMoneyEvent). */
export function isPositiveIntegerAmount(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isFinite(value) &&
    value > 0
  );
}

/**
 * سقف التغطية المثبت — دالة نقية تُرجع أعلى مبلغ معتمد قانونياً.
 *
 * الحدود (أدناها يفوز):
 *   1. claimedAmount      — لا اعتماد فوق ما طُلب أبداً
 *   2. maxCoverage        — ثمن الخطة المدفوع (الحقل الرقمي الوحيد
 *                            القابل للإثبات في المخطط) — null/غير موجب = بلا حد
 *   3. bookingTotal       — كراء الحجز نفسه (التعرض الفعلي للمنصة)
 *                            — ≤ 0 = بلا حد
 *
 * كل مدخل غير الصحيح الموجب (claimedAmount) يعيد 0 = لا تغطية.
 * الناتج عدد صحيح موجب (أو 0) — آمن دفترياً بلا كسور.
 */
export function computeClaimCap(
  claimedAmount: unknown,
  maxCoverage: number | null | undefined,
  bookingTotal: number | null | undefined
): number {
  if (!isPositiveIntegerAmount(claimedAmount)) return 0;
  let cap = claimedAmount;
  if (
    typeof maxCoverage === "number" &&
    Number.isFinite(maxCoverage) &&
    maxCoverage > 0
  ) {
    cap = Math.min(cap, Math.floor(maxCoverage));
  }
  if (
    typeof bookingTotal === "number" &&
    Number.isFinite(bookingTotal) &&
    bookingTotal > 0
  ) {
    cap = Math.min(cap, Math.floor(bookingTotal));
  }
  return Math.max(0, Math.floor(cap));
}
