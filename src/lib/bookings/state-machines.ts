// ═══════════════════════════════════════════════════════════════
// STANDARD — آلة حالات الحجز (المصدر الوحيد للحقيقة — Phase A/A2)
// دوال خالصة بلا I/O ولا استيرادات — تُختبر بالمللي ثانية.
//
// إصلاح القفل الميت (overdue deadlock): قبل هذا الملف كان `overdue`
// حالةً يتيمية بلا مخرج — سواق التأخير يكتبها (late-check) بينما
// releaseEscrowCore يرفض الحجوزات غير confirmed/active، فتبقى الوديعة
// محتجزة إلى الأبد رغم تراكم غراماتها. الآن:
//   • confirmed/active → overdue (انتقالات المسح مشروعة ومصرَّح بها)
//   • overdue → completed (الخروج القانوني الوحيد — عبر تحرير الضمان،
//     الذي يُدخل overdue ضمن الحالات المؤهلة للتحرير فتصبح غرامات
//     التأخير المتراكمة قابلة للوصول بدل حجز الودائع إلى الأبد).
//
// البند 7 من العقد (contract-terms.ts): «في حالة نزاع يُحتجز المبلغ
// حتى يتم الفصل» — ACTIVE_DISPUTE_STATUSES هو تعريف «النزاع النشط»
// الذي يستعلم منه مسار التحرير (409 DISPUTE_OPEN).
// ═══════════════════════════════════════════════════════════════

/** كل حالات الحجز القانونية — لا حالة خارج هذه القائمة. */
export const BOOKING_STATUSES = [
  "pending",
  "confirmed",
  "active",
  "overdue",
  "completed",
  "cancelled",
] as const;

export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/**
 * جدول الانتقالات القانوني — المصدر الوحيد:
 *   pending  → confirmed                     (السداد/تأكيد البائع)
 *   confirmed → active | overdue             (البدء | سواق التأخير)
 *   active   → completed | overdue           (التحرير | سواق التأخير)
 *   overdue  → completed                     (التحرير المتأخر — الخروج من القفل الميت)
 *   completed/cancelled → حالات نهائية بلا مخرج
 */
export const VALID_TRANSITIONS: Record<BookingStatus, readonly BookingStatus[]> = {
  pending: ["confirmed"],
  confirmed: ["active", "overdue"],
  active: ["completed", "overdue"],
  overdue: ["completed"],
  completed: [],
  cancelled: [],
};

/** الحالات المؤهلة لتحرير الضمان (escrow = held مطلوب دائماً على حدة). */
export const RELEASE_ELIGIBLE_STATUSES = [
  "confirmed",
  "active",
  "overdue",
] as const;

/** الحالات القابلة للإلغاء من مسار الإلغاء (مع سياسة الاسترداد). */
export const CANCEL_ELIGIBLE_STATUSES = [
  "pending",
  "confirmed",
  "active",
] as const;

/** الحالات التي يستهدفها سواق التأخير في الاستعلام (تشمل المتأخر للتراكم). */
export const SWEEP_TRACKED_STATUSES = [
  "confirmed",
  "active",
  "overdue",
] as const;

/** الحالات التي يجوز للمسح سمّها overdue (شرط الاستحواذ CAS). */
export const SWEEP_CLAIM_STATUSES = ["confirmed", "active"] as const;

/** تعريف «النزاع النشط» — البند 7: يمنع تحرير الضمان (409 DISPUTE_OPEN). */
export const ACTIVE_DISPUTE_STATUSES = [
  "filed",
  "under_review",
  "mediation",
  "appealed",
] as const;

/** هل الانتقال من → to قانوني؟ (حارس خالص للاستهلاك في المسارات والمسح) */
export function canTransition(from: string, to: string): boolean {
  const targets = VALID_TRANSITIONS[from as BookingStatus];
  return Array.isArray(targets) && (targets as readonly string[]).includes(to);
}

/** هل يجوز تحرير الضمان لهذه الثنائية (status, escrowStatus)؟ */
export function canRelease(status: string, escrowStatus: string): boolean {
  return (
    escrowStatus === "held" &&
    (RELEASE_ELIGIBLE_STATUSES as readonly string[]).includes(status)
  );
}

/** هل يجوز إلغاء الحجز عبر مسار الإلغاء (بسياسة الاسترداد)؟ */
export function canCancel(status: string): boolean {
  return (CANCEL_ELIGIBLE_STATUSES as readonly string[]).includes(status);
}
