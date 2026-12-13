// ═══════════════════════════════════════════════════════════════
// STANDARD.Rent — قضيب e-CCP البريدي (بريد الجزائر / BaridiMob)
// التحويل البريدي بلا واجهة برمجية عامة (خارجياً لا تُبرمج كشوفات
// الحساب البريدي) — لذا القضيب مبني على:
//   • حساب المنصة البريدي (CCP + مفتاح RIP) من متغيرات البيئة
//   • مرجع دفع فريد لكل تعبئة يضعه المستخدم في بيان الحوالة
//   • وصل التحويل الذي يقدّمه المستخدم للتحقق
// وضع sandbox: تأكيد تلقائي محاكى (مصنّف). وضع live: تحقق إداري
// مقابل كشف الحساب البريدي — القيد لا يحدث قبل التحقق مهما يكن.
// ═══════════════════════════════════════════════════════════════

export interface EccpAccount {
  holder: string; // اسم صاحب الحساب البريدي
  accountNumber: string; // رقم الحساب البريدي (CCP)
  ripKey: string; // مفتاح RIP (20 رقماً)
  mode: "sandbox" | "live";
}

const SANDBOX_ACCOUNT: EccpAccount = {
  holder: "STANDARD RENT — حساب تجريبي",
  accountNumber: "0079999900",
  ripKey: "00799999001234567890",
  mode: "sandbox",
};

export function isEccpLive(): boolean {
  return process.env.ECCP_MODE === "live";
}

/** حساب المنصة البريدي — live يتطلب المتغيرات الثلاثة كاملة (فشل آمن). */
export function getEccpAccount(): EccpAccount | null {
  if (isEccpLive()) {
    const holder = process.env.ECCP_HOLDER_NAME?.trim();
    const accountNumber = process.env.ECCP_ACCOUNT_NUMBER?.trim();
    const ripKey = process.env.ECCP_RIP_KEY?.trim();
    if (!holder || !accountNumber || !ripKey) {
      // وضع حقيقي بلا حساب مكتمل → القضيب غير متاح (لا سقوط صامتاً)
      return null;
    }
    return { holder, accountNumber, ripKey, mode: "live" };
  }
  return SANDBOX_ACCOUNT;
}

// أبجدية بلا ملتبسات (لا 0/O/1/I) — قابل للنسخ الشفهي والكتابي دون خطأ
const REF_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

/** مرجع دفع فريد (SR-ECP-XXXXXX) يُدرج في بيان الحوالة البريدية. */
export function generateEccpReference(): string {
  let suffix = "";
  for (let i = 0; i < 6; i++) {
    suffix += REF_ALPHABET[Math.floor(Math.random() * REF_ALPHABET.length)];
  }
  return `SR-ECP-${suffix}`;
}

/** صلاحية مرجع التعبئة البريدية قبل قبوله من العميل. */
export function isValidEccpReference(reference: string): boolean {
  return /^SR-ECP-[2-9A-HJ-NP-Z]{6}$/.test(reference);
}

/** صلاحية وصل التحويل: 5..30 محرفاً (أرقام/أحرف/شرطات) كما تصدرها بريد الجزائر. */
export function isValidTransferRef(ref: string): boolean {
  return /^[A-Za-z0-9-\u0660-\u0669]{5,30}$/.test(ref.trim());
}
