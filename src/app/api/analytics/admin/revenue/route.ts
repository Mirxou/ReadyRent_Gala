import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { isStaff } from "@/lib/roles";

/** VICTORY-V2: مفتاح اليوم بتقويم العمل (Africa/Algiers) بدل UTC —
 *  إيراد الليل لا يهاجر إلى يوم التقرير السابق (درس المناطق الزمنية). */
function dayKey(d: Date): string {
  return d.toLocaleDateString("en-CA", { timeZone: "Africa/Algiers" });
}

/**
 * GET /api/analytics/admin/revenue?days=30 — سلسلة الإيراد اليومي (منقول
 * حرفياً من _legacy_app/api/analytics/admin/revenue). الدخول محصور بـ
 * admin/staff. الحساب (كما في المانح):
 *   - كل الحجوزات المكتملة التي أُنشئت منذ بداية نافذة الأيام المطلوبة
 *     (المعطى days يُقيَّد بين 1 و365 والافتراضي 30)
 *   - تُجمع المبالغ وأعداد الحجوزات لكل تاريخ ISO، مع تهيئة صفرية لكل
 *     أيام النافذة من الأقدم إلى اليوم
 * الناتج: مصفوفة [{ date, revenue, bookings }] — المبالغ بالدينار الكامل.
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    if (!isStaff(user.role)) {
      return NextResponse.json(
        { error: "هذه التقارير للمشرفين فقط" },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const days = Math.min(
      Math.max(parseInt(searchParams.get("days") || "30", 10) || 30, 1),
      365
    );

    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    startDate.setHours(0, 0, 0, 0);

    // كل الحجوزات المكتملة داخل النافذة (منطق المانح حرفياً)
    const bookings = await db.booking.findMany({
      where: {
        status: "completed",
        createdAt: { gte: startDate },
      },
      select: {
        createdAt: true,
        totalPrice: true,
      },
      orderBy: { createdAt: "asc" },
    });

    // التجميع اليومي مع تهيئة كل أيام النافذة بالأصفار
    const revenueMap = new Map<string, { revenue: number; bookings: number }>();

    for (let i = 0; i < days; i++) {
      const d = new Date();
      d.setDate(d.getDate() - (days - 1 - i));
      const key = dayKey(d);
      revenueMap.set(key, { revenue: 0, bookings: 0 });
    }

    for (const b of bookings) {
      const key = dayKey(b.createdAt);
      const existing = revenueMap.get(key);
      if (existing) {
        existing.revenue += b.totalPrice;
        existing.bookings += 1;
      }
    }

    const data = Array.from(revenueMap.entries()).map(([date, val]) => ({
      date,
      revenue: val.revenue,
      bookings: val.bookings,
    }));

    return NextResponse.json(data);
  } catch (e) {
    console.error("analytics revenue GET error:", e);
    return NextResponse.json(
      { error: "خطأ في جلب بيانات الإيرادات" },
      { status: 500 }
    );
  }
}
