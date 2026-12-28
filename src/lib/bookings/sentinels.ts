// ═══════════════════════════════════════════════════════════════
// STANDARD — مفردات الأخطاء الحارسة لمسار المال (المصدر الوحيد)
// كانت اليوم أربعة أسماء لنقص الرصيد (INSUFFICIENT_FUNDS /
// INSUFFICIENT / INSUFFICIENT_BALANCE / INSUFFICIENT_AVAILABLE)
// واسمان للتسوية المتزامنة (BOOKING_ALREADY_SETTLED /
// ESCROW_ALREADY_SETTLED) موزعة على 7 ملفات — توحيد هنا.
// رموز HTTP و`code` في الاستجابات عقد عام — تبقى بمواقعها.
// ═══════════════════════════════════════════════════════════════

/** نقص رصيد المحفظة/الرصيد المتاح — الاسم الوحيد المعتمد. */
export const WALLET_INSUFFICIENT = "WALLET_INSUFFICIENT";

/** ضمان سُوِّي للتو في سباق متزامن (تحرير/إلغاء/استرداد إداري). */
export const ESCROW_ALREADY_SETTLED = "ESCROW_ALREADY_SETTLED";

/** طلب شراء تأمين لحجز موسوم مسبقاً — سباق الشراء المتزامن (CAS فشل). */
export const INSURANCE_ALREADY = "INSURANCE_ALREADY";

/** H3 (Phase H): مطالبة نشطة موجودة للذات الحجز — سباق التقديم المتزامن
 *  (بوابة CAS على Booking.hasOpenClaim فشلت: الخاسر قبل لمس أي دج). */
export const INSURANCE_CLAIM_ALREADY = "INSURANCE_CLAIM_ALREADY";

/** حجز غير قابل للسداد الآن (لم يُسدَّد بعد أو غيّرت حالته). */
export const BOOKING_NOT_PAYABLE = "BOOKING_NOT_PAYABLE";

/** حارس نقص الرصيد — يحل محل 4 مقارنات نصية متفرقة. */
export function isWalletInsufficient(e: unknown): boolean {
  return e instanceof Error && e.message === WALLET_INSUFFICIENT;
}

/** حارس التسوية المتزامنة — يحل محل مقارنتين نصيتين مفرقتين. */
export function isEscrowAlreadySettled(e: unknown): boolean {
  return e instanceof Error && e.message === ESCROW_ALREADY_SETTLED;
}

/** حارس الحجز غير القابل للسداد. */
export function isBookingNotPayable(e: unknown): boolean {
  return e instanceof Error && e.message === BOOKING_NOT_PAYABLE;
}
