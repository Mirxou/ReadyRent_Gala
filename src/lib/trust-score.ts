import { db } from "@/lib/db";
import { logger } from "@/lib/logger";

// ═══════════════════════════════════════════════════════════════
// درجة الثقة السيادية — إحكام S7 (12-COMPETITIVE §7 بند 4)
// خوارزمية حتمية موحّدة تحلّ محل الزيادات العشوائية السابقة
// (+3 لكل تزكية / +15 للتوثيق) — القيمة المخزّنة تعاد فهما
// واشتقاقًا من مكوّنات حقيقية بعد كل حدث كارما:
//   • التوثيق المجتمعي ............ 15 نقطة (ثابتة)
//   • التزكيات المستلمة ............ ×3 حتى 45
//   • متوسط تقييمات المنتجات ...... /5 ×40 (بائعون)
//   • حجوزات مكتملة بلا نزاع ....... ×2 حتى 10  ← مكوّن جديد (S7)
// المجموع الأقصى النظري 110 → يُقصّ إلى 100.
// الاتجاه: كل حدث كارما (تزكية/توثيق/اعتماد تقييم/إتمام حجز)
// يستدعي recomputeTrustScore(userId) — لا زيادات يدوية بعد اليوم.
// ═══════════════════════════════════════════════════════════════

export interface TrustBreakdown {
  verification: number;
  vouches: number;
  rating: number;
  completedBookings: number;
  total: number; // 0-100 مقصوصة
}

const MAX_VOUCH_SCORE = 45;
const MAX_RATING_SCORE = 40;
const MAX_COMPLETED_SCORE = 10;

/** أوزان الدرجات — تُحترم في recomputeTrustScore وتُكشف كما هي
 *  لعرضها في /api/social/score/me (شفافية تفسير الدرجة للعميل). */
export const TRUST_WEIGHTS = {
  verification: 15,
  perVouch: 3,
  maxVouches: MAX_VOUCH_SCORE,
  maxRating: MAX_RATING_SCORE,
  perCompletedBooking: 2,
  maxCompleted: MAX_COMPLETED_SCORE,
} as const;

/** طبقة الثقة من النقاط (نفس عتبات score/[userId]). */
export function trustTier(score: number): { tier: string; label: string } {
  if (score >= 80) return { tier: "fully_trusted", label: "ثقة سيادية كاملة" };
  if (score >= 60) return { tier: "highly_trusted", label: "موثوق جداً" };
  if (score >= 40) return { tier: "trusted", label: "عضو موثوق" };
  if (score >= 20) return { tier: "beginner", label: "ثقة ناشئة" };
  return { tier: "untrusted", label: "ثقة قيد البناء" };
}

/**
 * إحصاءات تقييمات متاجر المستخدم (سلسلة user→vendors→products→
 * reviews المُعتمَدة) — المصدر الوحيد للسلسلة؛ كانت منسوخة سابقاً
 * في مساري social/score (درس rating_aggregation_*: ثلاث نسخ من
 * مشوّاة واحدة — المحرك والمساران) فانفصلت الأرقام المعروضة عن
 * المُصنَّفة. المسارات تقرأ من هنا فلا انفصال.
 */
export async function getVendorRatingStats(
  userId: string
): Promise<{ avgRating: number; reviewCount: number }> {
  const vendorRows = await db.vendor.findMany({
    where: { userId },
    select: { id: true },
  });
  const vendorIds = vendorRows.map((v) => v.id);
  if (vendorIds.length === 0) return { avgRating: 0, reviewCount: 0 };

  const productRows = await db.product.findMany({
    where: { vendorId: { in: vendorIds } },
    select: { id: true },
  });
  const productIds = productRows.map((p) => p.id);
  if (productIds.length === 0) return { avgRating: 0, reviewCount: 0 };

  const stats = await db.review.aggregate({
    where: { productId: { in: productIds }, status: "approved" },
    _avg: { rating: true },
    _count: true,
  });
  return {
    avgRating: stats._avg.rating ?? 0,
    reviewCount: stats._count,
  };
}

/**
 * حساب المكوّنات الحتمية لعضو واحد — قراءة فقط (لا كتابة).
 * التقييمات تُجمع عبر سلسلة user → vendors → products → reviews
 * (نفس سلسلة score/[userId] التاريخية).
 */
export async function computeTrustBreakdown(
  userId: string
): Promise<TrustBreakdown> {
  const [user, vouchCount, completedCount, ratingStats] = await Promise.all([
    db.user.findUnique({
      where: { id: userId },
      select: { isVerified: true },
    }),
    db.socialVouch.count({ where: { receiverId: userId } }),
    db.booking.count({
      where: { userId, status: "completed" },
    }),
    getVendorRatingStats(userId),
  ]);

  const { avgRating, reviewCount } = ratingStats;
  const hasReviews = reviewCount > 0;

  const verification = user?.isVerified ? TRUST_WEIGHTS.verification : 0;
  const vouches = Math.min(
    vouchCount * TRUST_WEIGHTS.perVouch,
    MAX_VOUCH_SCORE
  );
  const rating = hasReviews
    ? Math.round((avgRating / 5) * MAX_RATING_SCORE)
    : 0;
  const completedBookings = Math.min(
    completedCount * TRUST_WEIGHTS.perCompletedBooking,
    MAX_COMPLETED_SCORE
  );

  const raw = verification + vouches + rating + completedBookings;
  const total = Math.max(0, Math.min(100, raw));

  return { verification, vouches, rating, completedBookings, total };
}

/**
 * إعادة اشتقاق درجة الثقة المخزّنة بعد حدث كارما — الكتابة الوحيدة
 * المسموح بها لـ User.trustScore من الآن فصاعدًا. آمنة الفشل: خطأ
 * يُسجَّل ولا يكسر مسار العملية الأصلية — ويعيد null (لا 0: الصفر
 * درجة حقيقية مشروعة لعضو جديد، وتسريبه كنتیجة نجاح يضلّل العميل).
 */
export async function recomputeTrustScore(
  userId: string
): Promise<number | null> {
  try {
    const breakdown = await computeTrustBreakdown(userId);
    await db.user.update({
      where: { id: userId },
      data: { trustScore: breakdown.total },
    });
    return breakdown.total;
  } catch (e) {
    logger.error("trust-score", "recompute failed", {
      userId,
      error: e instanceof Error ? e.message : String(e),
    });
    return null;
  }
}
