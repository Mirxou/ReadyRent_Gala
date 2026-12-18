// ═══════════════════════════════════════════════════════════════
// STANDARD — مخزن رموز OTP للهاتف (ذاكرة العملية)
// منقول من النسخة القديمة (api/auth/phone/*): المانح خزّن الرموز عبر
// lib/social-auth (Twilio Verify) — تلك المكتبة غير موجودة في التطبيق
// الجديد، لذا نستخدم Map داخل الذاكرة بنافذة صلاحية 10 دقائق
// (كافية لنسخة تطوير أحادية النسخة — نفس فلسفة lib/rate-limiter).
// الملف داخل مجلد المسار لكنه ليس route.ts فلا يُسجَّل كمسار HTTP،
// ويُستورد من مساري send و verify لمشاركة الحالة.
// PHONE-UNIQUE (v): المطبّع normalizeDzPhone نُقل إلى lib/phone.ts
// ليشاركه register/profile/resolve-recipient — يبقى إعادة تصدير من
// هنا حفاظاً على مساحة الاستيراد القديمة دون تغيير أي مستدعٍ.
// ═══════════════════════════════════════════════════════════════

export { normalizeDzPhone } from "@/lib/phone";

export interface OtpEntry {
  code: string;
  expiresAt: number;
  attempts: number;
}

/** هاتف مُطبَّع → رمز OTP صالح 10 دقائق */
export const OTP_TTL_MS = 10 * 60 * 1000;

/** أقصى محاولات تحقق خاطئة قبل إبطال الرمز (طلب جديد لازم) */
export const OTP_MAX_ATTEMPTS = 5;

const otpStore = new Map<string, OtpEntry>();

/** إصدار رمز OTP لهاتف مُطبَّع — يُلغي أي رمز سابق وينظّف المنتهية. */
export function issueOtp(phone: string, code: string): void {
  const now = Date.now();
  for (const [key, entry] of otpStore) {
    if (now > entry.expiresAt) {
      otpStore.delete(key);
    }
  }
  otpStore.set(phone, {
    code,
    expiresAt: now + OTP_TTL_MS,
    attempts: 0,
  });
}

/**
 * التحقق من رمز OTP: صحيح → يُحذف (استخدام واحد)، خاطئ → تُحسب محاولة،
 * وتُحذف المادة عند تجاوز الحد. المنتهي الصلاحية يُحذف ويُعدّ فاشلاً.
 * (رسالة المانح الموحدة: "رمز التحقق غير صحيح أو منتهي الصلاحية")
 */
export function verifyOtp(phone: string, code: string): boolean {
  const entry = otpStore.get(phone);
  if (!entry) {
    return false;
  }
  if (Date.now() > entry.expiresAt) {
    otpStore.delete(phone);
    return false;
  }
  if (entry.code === code) {
    otpStore.delete(phone);
    return true;
  }
  entry.attempts += 1;
  if (entry.attempts >= OTP_MAX_ATTEMPTS) {
    otpStore.delete(phone);
  } else {
    otpStore.set(phone, entry);
  }
  return false;
}
