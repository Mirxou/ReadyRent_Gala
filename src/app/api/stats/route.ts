import { NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import { db } from "@/lib/db";
import { satisfactionPctFromAvg } from "@/lib/platform-stats";

/**
 * GET /api/stats — إحصاءات المنصة الحيّة (عام، بلا جلسة).
 * Phase K: بديل أرقام catalog-hero الثابتة — كل رقم يُحسب من القاعدة:
 *   • products         — منتجات متاحة للكراء (isAvailable + listingType=rental)
 *   • vendors          — بائعون نشطون معتمدون (isActive + isVerified)
 *   • locations        — المواقع الفريدة الموقّعة في المنتجات المتاحة
 *   • satisfactionPct  — متوسط التقييمات المعتمدة كنسبة من 5 (null بلا تقييمات)
 * فشل التحميل يُخفى لدى العميل (شريط الإحصاءات يختفي) — لا رقم مُختلق.
 */
export async function GET() {
  try {
    const [products, vendors, located, reviewsAgg] = await Promise.all([
      db.product.count({ where: { isAvailable: true, listingType: "rental" } }),
      db.vendor.count({ where: { isActive: true, isVerified: true } }),
      db.product.findMany({
        where: {
          isAvailable: true,
          listingType: "rental",
          locationName: { not: null },
        },
        distinct: ["locationName"],
        select: { locationName: true },
      }),
      db.review.aggregate({
        where: { status: "approved" },
        _avg: { rating: true },
        _count: { _all: true },
      }),
    ]);

    // الرضا يُحسب فقط عند وجود تقييمات معتمدة فعلاً — لا نسبة افتراضية
    const approvedReviews = reviewsAgg._count._all;
    return NextResponse.json({
      products,
      vendors,
      locations: located.length,
      satisfactionPct:
        approvedReviews > 0
          ? satisfactionPctFromAvg(reviewsAgg._avg.rating)
          : null,
    });
  } catch (e) {
    logger.error("api/stats", "stats GET error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل إحصاءات المنصة" },
      { status: 500 }
    );
  }
}
