import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";

/**
 * GET /api/analytics/daily/summary — ملخص اليوم (منقول حرفياً من
 * _legacy_app/api/analytics/daily/summary). جمهور المانح هو الإدارة، لذا
 * الدخول محصور بـ admin/staff. المقاييس (كما في المانح):
 *   - الحجوزات الجديدة اليوم (منذ بداية اليوم المحلي)
 *   - المستخدمون الجدد اليوم
 *   - إيراد اليوم (مجموع الحجوزات المكتملة المنشأة اليوم)
 *   - المنتجات المتاحة + الحجوزات الجارية الآن
 * المبالغ بالدينار الجزائري الكامل.
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    if (user.role !== "admin" && user.role !== "staff") {
      return NextResponse.json(
        { error: "هذه التقارير للمشرفين فقط" },
        { status: 403 }
      );
    }

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const [
      newBookings,
      newUsers,
      todayRevenue,
      activeProducts,
      activeBookings,
    ] = await Promise.all([
      db.booking.count({ where: { createdAt: { gte: todayStart } } }),
      db.user.count({ where: { createdAt: { gte: todayStart } } }),
      db.booking.aggregate({
        _sum: { totalPrice: true },
        where: { status: "completed", createdAt: { gte: todayStart } },
      }),
      db.product.count({ where: { isAvailable: true } }),
      db.booking.count({ where: { status: "active" } }),
    ]);

    return NextResponse.json({
      date: todayStart.toISOString().split("T")[0],
      newBookings,
      newUsers,
      revenue: todayRevenue._sum.totalPrice ?? 0,
      activeProducts,
      activeBookings,
    });
  } catch (e) {
    console.error("analytics daily summary GET error:", e);
    return NextResponse.json(
      { error: "خطأ في جلب ملخص اليوم" },
      { status: 500 }
    );
  }
}
