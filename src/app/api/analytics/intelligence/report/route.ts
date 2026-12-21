import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { isStaff } from "@/lib/roles";

// ═══════════════════════════════════════════════════════════════
// GET /api/analytics/intelligence/report — تقرير الذكاء السوقي
// منقول من المانح (api/analytics/intelligence/report) بتكييف واحد
// موثّق: القفل على admin/staff يمرّ عبر getSessionUser مباشرة
// (الجلسة هنا تُعيد كائن المستخدم كاملاً بالدور، لا Session
// منفصلة كما في المانح). الرد بصيغة camelCase مباشرة بلا مغلف
// (نفس عرف مسارات analytics المجاورة في هذا التطبيق):
//   { overview, categories, topCities, bookingStatus }
//   — وليس { success, data: { total_products, … } snake_case }.
// ═══════════════════════════════════════════════════════════════

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }

    // تقرير الذكاء السوقي: حكر إداري (admin/staff) كما في المانح
    if (!isStaff(user.role)) {
      return NextResponse.json({ error: "ممنوع" }, { status: 403 });
    }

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
        totalRevenue: totalRevenue._sum.totalPrice ?? 0,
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
    logger.error("api/api/analytics/intelligence/report", "intelligence report error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "خطأ في جلب تقرير الذكاء السوقي" },
      { status: 500 }
    );
  }
}
