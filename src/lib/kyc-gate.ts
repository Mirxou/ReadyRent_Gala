import { db } from "@/lib/db";

// ═══════════════════════════════════════════════════════════════
// بوابة KYC/KYB المشتركة (15-KYC-KYB-ACTIVATION)
// «موثّق» = مفتاح: كل مسار مالي/تعاقدي يتطلب isVerified — الرفض
// يعاد برسالة عربية + كود KYC_REQUIRED فتلتقطه الواجهة وترشد
// المستخدم إلى قسم التوثيق بدل عرض خطأ خام.
// KYB: بوابة الكيان التجاري للبائع (kybStatus على المتجر) —
// تُستعمل في طلبات السحب: هوية الشخص + توثيق الكيان معًا.
// ═══════════════════════════════════════════════════════════════

export const KYC_REQUIRED_CODE = "KYC_REQUIRED";
export const KYB_REQUIRED_CODE = "KYB_REQUIRED";

export const KYC_REQUIRED_ERROR =
  "وثّق هويتك أولاً لإتمام هذه العملية — وجه واحد واضح يقضي الأمر (توثيق مجتمعي فوري عبر 5 تزكيات). انتقل إلى قسم «الهوية».";

export const KYB_REQUIRED_ERROR =
  "متجرك لم يوثّق بعد ككيان تجاري (KYB) — قدم رقم السجل التجاري (RC) والرقم الجبائي (NIF) مع الوثائق الداعمة من لوحة البائع لتفعيل السحب.";

/** هل هوية المستخدم موثّقة؟ (صورة وجه + VLM + 5 تزكيات مجتمعية) */
export async function isKycVerified(userId: string): Promise<boolean> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { isVerified: true },
  });
  return user?.isVerified === true;
}

/** متجر البائع الموثّق للسحب: يملكه المستخدم وkybStatus=verified */
export async function getKybVerifiedVendor(userId: string) {
  const vendor = await db.vendor.findFirst({
    where: { userId, kybStatus: "verified" },
    select: { id: true, nameAr: true, name: true, kybStatus: true },
  });
  return vendor;
}

/** الإجابة الموحّدة لبوابة KYC — 403 + كود + رسالة توجيهية */
export function kycRequiredResponse() {
  return Response.json(
    { error: KYC_REQUIRED_ERROR, code: KYC_REQUIRED_CODE },
    { status: 403 }
  );
}

/** الإجابة الموحّدة لبوابة KYB — 403 + كود + رسالة توجيهية */
export function kybRequiredResponse() {
  return Response.json(
    { error: KYB_REQUIRED_ERROR, code: KYB_REQUIRED_CODE },
    { status: 403 }
  );
}
