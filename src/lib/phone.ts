// ═══════════════════════════════════════════════════════════════
// STANDARD — مطبّع رقم الهاتف الجزائري (مكتبة مشتركة)
// PHONE-UNIQUE (v): كان normalizeDzPhone داخل مجلد مسار
// api/auth/phone/_otp-store ولا يصل إليه إلا مسارا الهاتف.
// رُقّيت إلى lib لتشاركها كل بوابات كتابة User.phone
// (register/profile/verify) وقراءاته (resolve-recipient) —
// قاعدة واحدة: كل رقم يُخزَّن بصيغة محلية مُطبَّعة 0XXXXXXXXX
// أو null، فتصبح المقارنات والمؤشر الفريد صحيحة دائماً.
// ═══════════════════════════════════════════════════════════════

/**
 * توحيد رقم هاتف جزائري إلى الصيغة المحلية 0XXXXXXXXX.
 * يقبل: 0555123456 / +213555123456 / 00213555123456 (مع مسافات وشرطات).
 * يعيد null إن كان الرقم بصيغة غير جزائرية.
 * (قواعد الشبكة الجزائرية المعروفة: 0[5-7] + 8 أرقام.)
 */
export function normalizeDzPhone(raw: string): string | null {
  const compact = raw.replace(/[\s\-().]/g, "");
  if (/^0[5-7]\d{8}$/.test(compact)) {
    return compact;
  }
  const intl = /^(?:\+213|00213)([5-7]\d{8})$/.exec(compact);
  if (intl) {
    return `0${intl[1]}`;
  }
  return null;
}
