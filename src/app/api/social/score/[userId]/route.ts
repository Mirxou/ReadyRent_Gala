import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";

// ═══════════════════════════════════════════════════════════════
// GET /api/social/score/[userId] — نقاط ثقة عضو آخر (عام للمسجّلين)
// منقول من المانح (api/social/score/[userId]) مع تكييفين موثّقين
// (نفس منهج score/me المجاور):
//   • لا calculateTrustBreakdown هنا — الحقيقة المخزّنة هي
//     User.trustScore (ترتفع بكارما هذا التطبيق: +3 لكل تزكية،
//     +15 للتوثيق)، والمكونات تُحتسب من نفس القواعد.
//   • المنتجات تُملك عبر Vendor → User (لا Product.vendorId =
//     userId كما في القديم) فتُجمع التقييمات عبر السلسلة.
// الفرق عن score/me: الاستعلام عن أي userId (شريكك في التزكية/
// الحجز) وليس فقط صاحب الجلسة.
// ═══════════════════════════════════════════════════════════════

/** طبقة الثقة من النقاط المخزّنة (نفس عتبات score/me). */
function trustTier(score: number): { tier: string; label: string } {
  if (score >= 80) return { tier: "fully_trusted", label: "ثقة سيادية كاملة" };
  if (score >= 60) return { tier: "highly_trusted", label: "موثوق جداً" };
  if (score >= 40) return { tier: "trusted", label: "عضو موثوق" };
  if (score >= 20) return { tier: "beginner", label: "ثقة ناشئة" };
  return { tier: "untrusted", label: "ثقة قيد البناء" };
}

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

    // تزكياته المستلمة + تقييمات منتجاته (سلسلة user → vendors → products)
    const [vouchCount, vendorRows] = await Promise.all([
      db.socialVouch.count({ where: { receiverId: member.id } }),
      db.vendor.findMany({
        where: { userId: member.id },
        select: { id: true },
      }),
    ]);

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
          where: { productId: { in: productIds } },
          _avg: { rating: true },
          _count: true,
        });
        avgRating = reviewStats._avg.rating ?? 0;
        reviewCount = reviewStats._count;
      }
    }

    // مكونات التقسيم من قواعد كارما هذا التطبيق (نفس score/me)
    const verificationComponent = member.isVerified ? 15 : 0;
    const vouchesComponent = Math.min(vouchCount * 3, 45);
    const ratingComponent =
      reviewCount > 0 ? Math.round((avgRating / 5) * 40) : 0;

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
        verification: verificationComponent,
        vouches: vouchesComponent,
        rating: ratingComponent,
      },
      tier,
      tierLabel: label,
    });
  } catch (e) {
    console.error("social score [userId] error:", e);
    return NextResponse.json(
      { error: "تعذّر تحميل نقاط الثقة — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
