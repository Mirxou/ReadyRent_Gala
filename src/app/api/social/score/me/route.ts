import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";

// ═══════════════════════════════════════════════════════════════
// GET /api/social/score/me — تفصيل نقاط ثقتي (توجب الجلسة)
// منقول من donor (api/social/score/me) مع تكييفين موثّقين:
//   • recalcAndSyncTrustScore غير موجود في التطبيق الجديد ولا في
//     المانح (lib/trust-score-sync مفقود من كليهما) — فالمصدر
//     الوحيد للحقيقة هنا هو User.trustScore المخزّنة، تُرفع فعلياً
//     عند أحداث الكارما (+3 لكل تزكية، +15 للتوثيق — انظر
//     api/identity). overallScore = القيمة المخزّنة كما هي.
//   • في المخطط الجديد المنتجات تُملك عبر Vendor → User (وليس
//     Product.vendorId = userId كما في القديم) — فتُجمع تقييمات
//     منتجات بائعي المستخدم عبر سلسلة user → vendors → products.
// مكونات التقسيم (verification/vouches/rating) تُحتسب من قواعد
// الكارما الحقيقية المطبّقة في هذا التطبيق، لا من مكتبة مفقودة.
// ═══════════════════════════════════════════════════════════════

const MAX_TRUST = 100;

/** طبقة الثقة من النقاط المخزّنة (عتبات بديلة getTrustLevel القديم). */
function trustTier(score: number): { tier: string; label: string } {
  if (score >= 80) return { tier: "fully_trusted", label: "ثقة سيادية كاملة" };
  if (score >= 60) return { tier: "highly_trusted", label: "موثوق جداً" };
  if (score >= 40) return { tier: "trusted", label: "عضو موثوق" };
  if (score >= 20) return { tier: "beginner", label: "ثقة ناشئة" };
  return { tier: "untrusted", label: "ثقة قيد البناء" };
}

/** GET — نقاطي الكلية + الإحصاءات + مكونات التقسيم + الطبقة. */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "يلزم تسجيل الدخول" }, { status: 401 });
    }

    // التزكيات: مستلمة ومرسلة
    const [vouchCount, sentVouchCount] = await Promise.all([
      db.socialVouch.count({ where: { receiverId: user.id } }),
      db.socialVouch.count({ where: { senderId: user.id } }),
    ]);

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
          where: { productId: { in: productIds } },
          _avg: { rating: true },
          _count: true,
        });
        avgRating = reviewStats._avg.rating ?? 0;
        reviewCount = reviewStats._count;
      }
    }

    // مكونات التقسيم من قواعد كارما هذا التطبيق:
    //   +15 للتوثيق، +3 لكل تزكية (بسقف 45)، والتقييم حتى 40 نقطة
    const verificationComponent = user.isVerified ? 15 : 0;
    const vouchesComponent = Math.min(vouchCount * 3, 45);
    const ratingComponent =
      reviewCount > 0 ? Math.round((avgRating / 5) * 40) : 0;

    const { tier, label } = trustTier(user.trustScore);

    return NextResponse.json({
      overallScore: user.trustScore,
      isVerified: user.isVerified,
      vouchCount,
      sentVouchCount,
      reviewCount,
      avgRating: Math.round(avgRating * 10) / 10,
      components: {
        verification: verificationComponent,
        vouches: vouchesComponent,
        rating: ratingComponent,
      },
      tier,
      tierLabel: label,
      maxTrust: MAX_TRUST,
    });
  } catch (e) {
    console.error("social score me error:", e);
    return NextResponse.json(
      { error: "تعذّر تحميل نقاط الثقة — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
