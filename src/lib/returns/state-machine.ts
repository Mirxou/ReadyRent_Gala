// ═══════════════════════════════════════════════════════════════
// STANDARD — آلة حالات المرتجعات (Phase J/J1)
// (المصدر الوحيد للحقيقة — دوال خالصة بلا I/O ولا استيرادات —
// تُختبر بالمللي ثانية، نمط src/lib/insurance/claims.ts حرفياً)
//
// دورة الحياة (المصدر الوحيد):
//   pending   → approved | rejected      (قرار الفريق على الطلب)
//   approved  → completed                (إنهاء الإرجاع بعد استلام الأصل)
//   rejected/completed → حالات نهائية بلا مخرج
//
// قواعد صارمة غير قابلة للتفاوض:
//   • لا مال هنا إطلاقاً — قرار الإرجاع حالة فقط؛ تحرير الضمان
//     يبقى على مساره المالي الخاص (release-deposit) فلا ازدواج.
//   • الرفض بلا سبب مكتوب (note) ممنوع — المسار يرفضه قبل CAS.
//   • طلب نشط واحد لكل حجز — الحالات النشطة هي القفل والنهائية
//     هي التحرير (نفس عقد CAS النشط/النهائي في مطالبات التأمين).
//   • الاستحواذ CAS: updateMany محروس على الحالة المرّة — سباق
//     قرارين متضادين مستحيل: الخاسر يُخبَر 409 قبل أي تغيير.
// ═══════════════════════════════════════════════════════════════

/** كل حالات المرتجعات القانونية — لا حالة خارج هذه القائمة. */
export const RETURN_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "completed",
] as const;

export type ReturnStatus = (typeof RETURN_STATUSES)[number];

/**
 * الحالات النشطة — تسدّ طلب إرجاع جديد على ذات الحجز
 * (POST /api/returns يرفض إنشاء طلب جديد أثناء النشط).
 */
export const ACTIVE_RETURN_STATUSES: readonly ReturnStatus[] = [
  "pending",
  "approved",
];

/** الحالات النهائية — تحرّر الحجز وسمحت بإعادة التقديم. */
export const TERMINAL_RETURN_STATUSES: readonly ReturnStatus[] = [
  "rejected",
  "completed",
];

/** جدول الانتقالات القانوني — المصدر الوحيد (J2: pending → approved|rejected، approved → completed). */
export const RETURN_TRANSITIONS: Record<
  ReturnStatus,
  readonly ReturnStatus[]
> = {
  pending: ["approved", "rejected"],
  approved: ["completed"],
  rejected: [],
  completed: [],
};

/** هل الانتقال from → to قانوني؟ (حارس خالص للاستهلاك في المسارات) */
export function canTransitionReturn(from: string, to: string): boolean {
  const targets = RETURN_TRANSITIONS[from as ReturnStatus];
  return Array.isArray(targets) && (targets as readonly string[]).includes(to);
}

/** تسميات الحالات بالعربية — للعرض في الواجهة وطابور الإدارة (نفس التسميات القديمة حرفياً). */
export const RETURN_STATUS_LABELS_AR: Record<ReturnStatus, string> = {
  pending: "قيد المراجعة",
  approved: "مقبول",
  rejected: "مرفوض",
  completed: "مكتمل",
};
