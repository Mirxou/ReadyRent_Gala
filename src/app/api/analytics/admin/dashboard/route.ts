import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import { requireRole } from "@/lib/auth-gate";
import { STAFF_ROLES } from "@/lib/roles";
import { db } from "@/lib/db";

/**
 * GET /api/analytics/admin/dashboard — لوحة تحليلات المنصة (منقول من
 * _legacy_app/api/analytics/admin/dashboard مع مجاميع جسر 1-c). الدخول محصور
 * بـ admin/staff. المقاييس:
 *   - الإجماليات (المانح): المستخدمون، المنتجات، الحجوزات، المنتجات المتاحة
 *   - إيراد المكتمل/المعلّق/الجاري (مجاميع المانح + جسر 1-c)
 *   - أعداد الحجوزات حسب الحالة (groupBy المانح)
 *   - إجمالي البائعين + حجوزات هذا الشهر/الشهر الفائت + نسبة النمو
 * المبالغ بالدينار الجزائري الكامل (أعداد صحيحة).
 */
export async function GET(req: NextRequest) {
  try {
    const gate = await requireRole(req, ...STAFF_ROLES);
    if (!gate.ok) {
      return gate.response;
    }

    const now = new Date();
    const thisMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);

    const [
      totalUsers,
      totalVendors,
      totalProducts,
      totalBookings,
      completedRevenue,
      pendingRevenue,
      activeRevenue,
      statusCounts,
      activeProducts,
      thisMonthCount,
      lastMonthCount,
    ] = await Promise.all([
      db.user.count(),
      db.vendor.count(),
      db.product.count(),
      db.booking.count(),
      db.booking.aggregate({
        _sum: { totalPrice: true },
        where: { status: "completed" },
      }),
      db.booking.aggregate({
        _sum: { totalPrice: true },
        where: { status: "pending" },
      }),
      db.booking.aggregate({
        _sum: { totalPrice: true },
        where: { status: "active" },
      }),
      db.booking.groupBy({ by: ["status"], _count: { id: true } }),
      db.product.count({ where: { isAvailable: true } }),
      db.booking.count({ where: { createdAt: { gte: thisMonthStart } } }),
      db.booking.count({
        where: { createdAt: { gte: lastMonthStart, lt: thisMonthStart } },
      }),
    ]);

    const statusMap: Record<string, number> = {};
    for (const s of statusCounts) {
      statusMap[s.status] = s._count.id;
    }

    return NextResponse.json({
      totalUsers,
      totalVendors,
      totalProducts,
      totalBookings,
      completedRevenue: Number(completedRevenue._sum.totalPrice ?? 0), // Number(): درع Phase L (bigint على PG)
      pendingRevenue: Number(pendingRevenue._sum.totalPrice ?? 0),
      activeRevenue: Number(activeRevenue._sum.totalPrice ?? 0),
      activeBookings: statusMap["active"] ?? 0,
      pendingBookings: statusMap["pending"] ?? 0,
      completedBookings: statusMap["completed"] ?? 0,
      activeProducts,
      thisMonthBookings: thisMonthCount,
      lastMonthBookings: lastMonthCount,
      growthPercent:
        lastMonthCount > 0
          ? Math.round(((thisMonthCount - lastMonthCount) / lastMonthCount) * 100)
          : 0,
    });
  } catch (e) {
    logger.error("api/analytics/admin/dashboard", "analytics dashboard GET error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "خطأ في جلب إحصائيات لوحة التحكم" },
      { status: 500 }
    );
  }
}
