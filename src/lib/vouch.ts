// ═══ STANDARD — نواة التزكية الاجتماعية (المصدر الوحيد) ═══
// سطح واحد لإنشاء تزكية SocialVouch تستعمله المساران معاً:
//   • POST /api/social/vouch/[userId] (المعرّف في المسار)
//   • POST /api/identity {action:"vouch"} (المعرّف في الجسم)
// قبل الدمج كان السطحان متشعبين فعلياً: حرّاس مختلفة (تحقق/معدل/سقف)،
// عقود استجابة متباينة، وأثر ثقة منحرف (+3 يدوي مقابل إعادة اشتقاق
// حتمية) — الآن حرّاس واحدون وأثر واحد: recomputeTrustScore (سقف 100
// داخلي، يصحح أي انحراف تاريخي تلقائياً بدل تكديسه).
import { db } from "@/lib/db";
import { recomputeTrustScore } from "@/lib/trust-score";
import { rateLimit } from "@/lib/rate-limiter";

/** سقف التزكيات المستلمة للعضو الواحد (حرّ القديم الموحّد). */
export const VOUCH_MAX_RECEIVED = 20;

export type VouchOutcome =
  | { ok: true; trustScore?: number; vouchCount: number }
  | { ok: false; status: 400 | 403 | 404 | 409 | 429; error: string };

/**
 * إنشاء تزكية من sender إلى receiver بكل الحرّاس الموحّدة بالترتيب:
 * معدل 10/ساعة → موثّق → لا ذاتية → مستلم موجود → سقف 20 مستلمة →
 * لا تكرار (فحص مسبق + التقاط P2002 للسباق) → إعادة اشتقاق حتمية.
 */
export async function createVouch(
  senderId: string,
  senderVerified: boolean,
  receiverId: string
): Promise<VouchOutcome> {
  const rateCheck = await rateLimit(`social-vouch:${senderId}`, 10, 60 * 60 * 1000);
  if (!rateCheck.allowed) {
    return {
      ok: false,
      status: 429,
      error: "لقد تجاوزت حد التزكيات (10 في الساعة). حاول لاحقاً.",
    };
  }
  if (!senderVerified) {
    return {
      ok: false,
      status: 403,
      error: "يجب أن تكون موثقاً للتصويت لصالح مستخدم آخر",
    };
  }
  if (senderId === receiverId) {
    return {
      ok: false,
      status: 400,
      error: "لا يمكنك التصويت لصالح نفسك",
    };
  }
  const recipient = await db.user.findUnique({
    where: { id: receiverId },
    select: { id: true },
  });
  if (!recipient) {
    return { ok: false, status: 404, error: "المستخدم المستلم غير موجود" };
  }
  const vouchCount = await db.socialVouch.count({ where: { receiverId } });
  if (vouchCount >= VOUCH_MAX_RECEIVED) {
    return {
      ok: false,
      status: 400,
      error: "وصل هذا المستخدم إلى الحد الأقصى من التوصيات",
    };
  }
  const existing = await db.socialVouch.findUnique({
    where: { senderId_receiverId: { senderId, receiverId } },
    select: { id: true },
  });
  if (existing) {
    return { ok: false, status: 409, error: "سبق أن وكّدت هذا العضو" };
  }
  try {
    await db.socialVouch.create({ data: { senderId, receiverId } });
  } catch (e) {
    // سباق التكرار: القيد الفريد @@unique([senderId, receiverId])
    if ((e as { code?: string })?.code === "P2002") {
      return { ok: false, status: 409, error: "سبق أن وكّدت هذا العضو" };
    }
    throw e;
  }
  // أثر الثقة: إعادة اشتقاق حتمية (تستبدل الزيادة اليدوية +3 —
  // نفس النتيجة للحالة العادية وتصحح الانحراف التاريخي).
  const trustScore = await recomputeTrustScore(receiverId);
  if (trustScore === null) {
    // اشتقاق فاشل — لا نسرب قيمة زائفة؛ التزكية نفسها نجحت
    return { ok: true, vouchCount: vouchCount + 1 };
  }
  return { ok: true, trustScore, vouchCount: vouchCount + 1 };
}
