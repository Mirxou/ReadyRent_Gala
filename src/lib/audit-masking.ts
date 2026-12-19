/**
 * تقنيع سجل التدقيق — السياسة الوحيدة لكل مساحات العرض الإدارية.
 *
 * السياق (bend: activity_logs_unmasked_reset_tokens):
 *   forgot-password يكتب في ActivityLog بصيغة
 *   "reset_token:<bcryptHash>:<expiresAtMs>" — الهاش حساس بحد ذاته
 *   (قابل للاستغلال عبر مقارنة القواميس إذا تسرب، ويكشف توقيت طلبات
 *   الاستعادة). كانت /api/system?audit=1 تقنعه بينما /api/admin/
 *   activity-logs — ذو الجمهور الأوسع (staff بدل admin) — كانت
 *   تمرّره خاماً: حماية معكوسة بالنسبة للجمهور.
 *
 * القاعدة: أي سجل reset_token لا يغادر الخادم كاملاً أبداً، في أي
 * مساحة عرض — فالسياسة موحّدة لا مرتبطة بالمسار.
 */

const MASKED_AUDIT_PREFIXES: [prefix: string, label: string][] = [
  ["reset_token:", "reset_token:[masked]"],
];

export function maskAuditAction(action: string): string {
  for (const [prefix, label] of MASKED_AUDIT_PREFIXES) {
    if (action.startsWith(prefix)) return label;
  }
  return action;
}
