import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { computeTrustBreakdown, trustTier } from "@/lib/trust-score";

// ═══════════════════════════════════════════════════════════════
// GET /api/social/score/me — تفصيل نقاط ثقتي (توجب الجلسة)
// موحّد الآن مع محرك الخوارزمية الحتمية src/lib/trust-score.ts
// (إحكام S7): القيمة المخزّنة تُشتق بعد كل حدث كارما من مكوّنات
// حقيقية — التوثيق 15 / التزكيات ×3 حتى 45 / التقييم حتى 40 /
// حجوزات مكتملة ×2 حتى 10 (مكوّن جديد) — والمكوّنات هنا تُقرأ من
// المحرك نفسه فلا انفصال بين المخزّن والمعروض.
// ═══════════════════════════════════════════════════════════════

/** GET — نقاطي الكلية + الإحصاءات + مكونات التقسيم + الطبقة. */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "يلزم تسجيل الدخول" }, { status: 401 });
    }

    const sentVouchCount = await db.socialVouch.count({
      where: { senderId: user.id },
    });
    const vouchCount = await db.socialVouch.count({
      where: { receiverId: user.id },
    });

    // تقييمات منتجات بائعيّ (سلسلة user → vendors → products → reviews)
    const vendorRows = await db.vendor.findMany({
      where: { userId: user.id },
      select: { id: true },
    });
    const vendorIds = vendorRows.map((v) => v.id);

    let avgRating = 0;
    let reviewCount = 0;
    if (vendorIds.length > 0) {
      const productRows = await db.product.findMany({
        where: { vendorId: { in: vendorIds } },
        select: { id: true },
      });
      const productIds = productRows.map((p) => p.id);
      if (productIds.length > 0) {
        const reviewStats = await db.review.aggregate({
          where: { productId: { in: productIds }, status: "approved" },
          _avg: { rating: true },
          _count: true,
        });
        avgRating = reviewStats._avg.rating ?? 0;
        reviewCount = reviewStats._count;
      }
    }

    // المكوّنات الحتمية من المحرك الموحّد (S7)
    const breakdown = await computeTrustBreakdown(user.id);
    const { tier, label } = trustTier(user.trustScore);

    return NextResponse.json({
      overallScore: user.trustScore,
      isVerified: user.isVerified,
      vouchCount,
      sentVouchCount,
      reviewCount,
      avgRating: Math.round(avgRating * 10) / 10,
      components: {
        verification: breakdown.verification,
        vouches: breakdown.vouches,
        rating: breakdown.rating,
        completedBookings: breakdown.completedBookings,
      },
      weights: {
        verification: 15,
        perVouch: 3,
        maxVouches: 45,
        maxRating: 40,
        perCompletedBooking: 2,
        maxCompleted: 10,
      },
      tier,
      tierLabel: label,
      maxTrust: 100,
    });
  } catch (e) {
    console.error("social score me error:", e);
    return NextResponse.json(
      { error: "تعذّر تحميل نقاط الثقة — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
