import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { computeTrustBreakdown, getVendorRatingStats, trustTier } from "@/lib/trust-score";

// ═══════════════════════════════════════════════════════════════
// GET /api/social/score/[userId] — نقاط ثقة عضو آخر (عام للمسجّلين)
// موحّد مع محرك الخوارزمية الحتمية src/lib/trust-score.ts (S7):
// المكوّنات تُقرأ من المحرك نفسه (توثيق/تزكيات/تقييم/حجوزات
// مكتملة) فلا انفصال بين المخزّن والمعروض. الفرق عن score/me:
// الاستعلام عن أي userId (شريكك في التزكية/الحجز).
// ═══════════════════════════════════════════════════════════════

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  try {
    const requester = await getSessionUser(req);
    if (!requester) {
      return NextResponse.json({ error: "يلزم تسجيل الدخول" }, { status: 401 });
    }

    const { userId } = await params;
    if (!userId) {
      return NextResponse.json(
        { error: "معرّف المستخدم مطلوب" },
        { status: 400 }
      );
    }

    // بيانات العضو المستهدف (الاسم للعرض + نقاط الثقة المخزّنة)
    const member = await db.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        username: true,
        firstName: true,
        isVerified: true,
        trustScore: true,
      },
    });

    if (!member) {
      return NextResponse.json(
        { error: "العضو غير موجود" },
        { status: 404 }
      );
    }

    // المكوّنات الحتمية من المحرك الموحّد (S7) + تزكياته/تقييماته للعرض
    const [breakdown, vouchCount, ratingStats] = await Promise.all([
      computeTrustBreakdown(userId),
      db.socialVouch.count({ where: { receiverId: member.id } }),
      getVendorRatingStats(member.id),
    ]);
    const { avgRating, reviewCount } = ratingStats;


    const { tier, label } = trustTier(member.trustScore);

    return NextResponse.json({
      userId: member.id,
      displayName: member.firstName || member.username || "عضو",
      overallScore: member.trustScore,
      isVerified: member.isVerified,
      vouchCount,
      reviewCount,
      avgRating: Math.round(avgRating * 10) / 10,
      components: {
        verification: breakdown.verification,
        vouches: breakdown.vouches,
        rating: breakdown.rating,
        completedBookings: breakdown.completedBookings,
      },
      tier,
      tierLabel: label,
    });
  } catch (e) {
    logger.error("api/api/social/score/[userId]", "social score [userId] error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل نقاط الثقة — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
