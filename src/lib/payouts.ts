// ═══════════════════════════════════════════════════════════════
// STANDARD — مساعدات السحب (Phase E/E2 — المصدر الوحيد المشترك)
// تحقق حسابات التحويل اليدوي + آلة حالات طلب سحب المحفظة.
// مستخرجة من منطق route/vendors/payout-requests inline لكي يستهلكها
// مسار سحب المحفظة الجديد بنفس الصرامة (لا نسخ ثانية للقواعد).
// ═══════════════════════════════════════════════════════════════

/** وسائل سحب المحفظة — نفس فضاء القيم الذي يصرّح به مسار السحب الحالي. */
export const WITHDRAW_METHODS = ["baridimob", "ccp", "bank_card"] as const;
export type WithdrawMethod = (typeof WITHDRAW_METHODS)[number];

/** تسميات عربية لعرض الطابور. */
export const WITHDRAW_METHOD_LABELS: Record<string, string> = {
  baridimob: "باريدي موب (RIP)",
  ccp: "حساب بريدي (CCP)",
  bank_card: "بطاقة بنكية (RIB)",
};

/** سقف السحب الواحد — حرفي من القديم (مسار /api/wallet/withdraw). */
export const WITHDRAW_MAX_AMOUNT = 50_000;

/** تنظيف رقم الحساب — البشر يلصقونه بمسافات وشرطات. */
export function normalizeAccountNumber(raw: string): string {
  return raw.replace(/[\s-]/g, "");
}

/** تحقق رقم الحساب حسب الطريقة — يعيد رسالة عربية عند الخطأ، null عند الصلاحية. */
export function validateWithdrawAccount(
  method: WithdrawMethod,
  raw: string
): string | null {
  const normalized = normalizeAccountNumber(raw);
  if (!/^\d+$/.test(normalized)) {
    return "رقم الحساب يجب أن يحتوي أرقاماً فقط";
  }
  if (method === "ccp") {
    if (normalized.length < 8 || normalized.length > 20) {
      return "رقم الحساب البريدي (CCP) يجب أن يكون بين 8 و 20 رقماً";
    }
  } else if (normalized.length !== 20) {
    return method === "baridimob"
      ? "رقم RIP (باريدي موب) يجب أن يكون 20 رقماً"
      : "رقم RIB يجب أن يكون 20 رقماً";
  }
  return null;
}

export type WithdrawAction = "approve" | "reject" | "mark_paid";

/**
 * آلة حالات طلب السحب — مطابقة نمط طلبات دفع البائعين:
 *   pending  → approved   (الإدارة أقرّت — الحوالة مجدولة)
 *   pending  → paid       (حوالة اليوم نفسه — المرجع مطلوب)
 *   approved → paid       (المسار الطبيعي — المرجع مطلوب)
 *   pending/approved → rejected  (السبب مطلوب — المبلغ يُرتجع للمحفظة)
 *   نهائية: paid / rejected — لا انتقالات بعدها.
 */
export const WITHDRAW_TRANSITIONS: Record<WithdrawAction, readonly string[]> = {
  approve: ["pending"],
  reject: ["pending", "approved"],
  mark_paid: ["pending", "approved"],
};

/** تسميات عربية لحالات طلب السحب (الواجهة). */
export const WITHDRAW_STATUS_LABELS: Record<string, string> = {
  pending: "قيد المعالجة",
  approved: "معتمد — بانتظار الحوالة",
  paid: "محوَّل",
  rejected: "مرفوض — المبلغ رُتجع",
};
