import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { isStaff } from "@/lib/roles";

/**
 * GET /api/admin/bookings/stats — إحصاءات الحجوزات (منقول من النسخة القديمة
 * مع ملحقات الجسر). الدخول محصور بـ admin/staff. المقاييس:
 *   - العدد الكلي + جدول الأعداد حسب الحالة (groupBy المانح)
 *   - إيراد المكتمل/المعلّق/الجاري (مجاميع المانح)
 *   - حجوزات هذا الشهر/الشهر الفائت + نسبة النمو (المانح)
 *   - إجمالي الضمان المحتجز escrowHeld + عدد البائعين النشطين (ملحق الجسر)
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    if (!isStaff(user.role)) {
      return NextResponse.json(
        { error: "هذه الواجهة مخصّصة للإدارة" },
        { status: 403 }
      );
    }

    const now = new Date();
    const thisMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);

    const [
      total,
      statusCounts,
      completedRevenue,
      pendingRevenue,
      activeRevenue,
      escrowHeld,
      activeVendors,
      thisMonthCount,
      lastMonthCount,
    ] = await Promise.all([
      db.booking.count(),
      db.booking.groupBy({ by: ["status"], _count: { id: true } }),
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
      db.booking.aggregate({
        _sum: { totalPrice: true },
        where: { escrowStatus: "held" },
      }),
      db.vendor.count({ where: { isActive: true } }),
      db.booking.count({ where: { createdAt: { gte: thisMonthStart } } }),
      db.booking.count({
        where: {
          createdAt: { gte: lastMonthStart, lt: thisMonthStart },
        },
      }),
    ]);

    const byStatus: Record<string, number> = {};
    for (const s of statusCounts) {
      byStatus[s.status] = s._count.id;
    }

    return NextResponse.json({
      stats: {
        totalBookings: total,
        byStatus,
        completedRevenue: completedRevenue._sum.totalPrice ?? 0,
        pendingRevenue: pendingRevenue._sum.totalPrice ?? 0,
        activeRevenue: activeRevenue._sum.totalPrice ?? 0,
        escrowHeld: escrowHeld._sum.totalPrice ?? 0,
        activeVendors,
        thisMonthBookings: thisMonthCount,
        lastMonthBookings: lastMonthCount,
        growthPercent:
          lastMonthCount > 0
            ? Math.round(((thisMonthCount - lastMonthCount) / lastMonthCount) * 100)
            : 0,
      },
    });
  } catch (e) {
    logger.error("api/api/admin/bookings/stats", "admin booking stats GET error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر جلب إحصاءات الحجوزات" },
      { status: 500 }
    );
  }
}
