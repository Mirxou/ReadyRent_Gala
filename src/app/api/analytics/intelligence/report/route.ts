import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/auth-gate";
import { STAFF_ROLES } from "@/lib/roles";

// ═══════════════════════════════════════════════════════════════
// GET /api/analytics/intelligence/report — تقرير الذكاء السوقي
// منقول من المانح (api/analytics/intelligence/report) بتكييف واحد
// موثّق: القفل على admin/staff عبر بوابة requireRole الموحدة
// (الجلسة هنا تُعيد كائن المستخدم كاملاً بالدور، لا Session
// منفصلة كما في المانح). الرد بصيغة camelCase مباشرة بلا مغلف
// (نفس عرف مسارات analytics المجاورة في هذا التطبيق):
//   { overview, categories, topCities, bookingStatus }
//   — وليس { success, data: { total_products, … } snake_case }.
// ═══════════════════════════════════════════════════════════════

export async function GET(req: NextRequest) {
  try {
    // تقرير الذكاء السوقي: حكر إداري (admin/staff) كما في المانح — بوابة requireRole الموحدة
    const gate = await requireRole(req, ...STAFF_ROLES);
    if (!gate.ok) return gate.response;
    void gate.user; // البوابة وحدها كافية — لا استخدام للدور هنا

    const [
      totalProducts,
      totalVendors,
      totalUsers,
      completedBookings,
      totalRevenue,
      categoryBreakdown,
      topCities,
      avgRating,
      premiumCount,
      verifiedCount,
      bookingStatusBreakdown,
    ] = await Promise.all([
      db.product.count(),
      db.vendor.count(),
      db.user.count(),
      db.booking.count({ where: { status: "completed" } }),
      db.booking.aggregate({
        _sum: { totalPrice: true },
        where: { status: "completed" },
      }),
      db.category.findMany({
        select: {
          nameAr: true,
          slug: true,
          _count: { select: { products: true } },
        },
        orderBy: { products: { _count: "desc" } },
        take: 10,
      }),
      db.product.groupBy({
        by: ["locationName"],
        where: { locationName: { not: null } },
        _count: { id: true },
        orderBy: { _count: { id: "desc" } },
        take: 10,
      }),
      db.product.aggregate({ _avg: { rating: true } }),
      db.product.count({ where: { isPremium: true } }),
      db.product.count({ where: { isVerified: true } }),
      db.booking.groupBy({
        by: ["status"],
        _count: { id: true },
      }),
    ]);

    return NextResponse.json({
      overview: {
        totalProducts,
        totalVendors,
        totalUsers,
        completedBookings,
        totalRevenue: Number(totalRevenue._sum.totalPrice ?? 0), // Number(): درع Phase L (bigint على PG)
        averageRating: Math.round((avgRating._avg.rating ?? 0) * 10) / 10,
        premiumProducts: premiumCount,
        verifiedProducts: verifiedCount,
      },
      categories: categoryBreakdown.map((c) => ({
        name: c.nameAr,
        slug: c.slug,
        productCount: c._count.products,
      })),
      topCities: topCities
        .filter((c) => c.locationName !== null)
        .map((c) => ({
          city: c.locationName as string,
          productCount: c._count.id,
        })),
      bookingStatus: bookingStatusBreakdown.map((s) => ({
        status: s.status,
        count: s._count.id,
      })),
      generatedAt: new Date().toISOString(),
    });
  } catch (e) {
    logger.error("api/analytics/intelligence/report", "intelligence report error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "خطأ في جلب تقرير الذكاء السوقي" },
      { status: 500 }
    );
  }
}
