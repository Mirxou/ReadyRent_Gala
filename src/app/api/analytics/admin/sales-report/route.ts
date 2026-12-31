import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import { requireRole } from "@/lib/auth-gate";
import { STAFF_ROLES } from "@/lib/roles";
import { db } from "@/lib/db";
import { algiersDayKey } from "@/lib/date";

/**
 * GET /api/analytics/admin/sales-report?days=30 — تقرير المبيعات حسب
 * التصنيف (منقول حرفياً من _legacy_app/api/analytics/admin/sales-report).
 * الدخول محصور بـ admin/staff. الحساب (كما في المانح):
 *   - كل الحجوزات المكتملة داخل النافذة (المعطى days يُقيَّد بين 1 و365
 *     والافتراضي 30) مع جلب تصنيف كل منتج
 *   - تجميع الإيراد وعدد الحجوزات لكل تصنيف ثم الترتيب تنازلياً بالإيراد
 *   - نسبة كل تصنيف من إجمالي الإيراد (مقربة لعُشر بالمئة)
 * الناتج: { periodDays, startDate, endDate, totalRevenue, totalBookings,
 * categories: [{ categoryId, name, slug, revenue, bookings,
 * revenuePercentage }] } — المبالغ بالدينار الكامل.
 */
export async function GET(req: NextRequest) {
  try {
    const gate = await requireRole(req, ...STAFF_ROLES);
    if (!gate.ok) {
      return gate.response;
    }

    const { searchParams } = new URL(req.url);
    const days = Math.min(
      Math.max(parseInt(searchParams.get("days") || "30", 10) || 30, 1),
      365
    );

    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    startDate.setHours(0, 0, 0, 0);

    // الحجوزات المكتملة مع معلومات المنتج والتصنيف (منطق المانح حرفياً)
    const bookings = await db.booking.findMany({
      where: {
        status: "completed",
        createdAt: { gte: startDate },
      },
      select: {
        totalPrice: true,
        product: {
          select: {
            categoryId: true,
            category: {
              select: {
                id: true,
                nameAr: true,
                slug: true,
              },
            },
          },
        },
      },
    });

    // التجميع حسب التصنيف
    const categoryMap = new Map<
      string,
      {
        categoryId: string;
        name: string;
        slug: string;
        revenue: number;
        bookings: number;
      }
    >();

    for (const b of bookings) {
      if (!b.product?.category) continue;

      const cat = b.product.category;
      const existing = categoryMap.get(cat.id);

      if (existing) {
        existing.revenue += Number(b.totalPrice); // Number(): درع Phase L
        existing.bookings += 1;
      } else {
        categoryMap.set(cat.id, {
          categoryId: cat.id,
          name: cat.nameAr,
          slug: cat.slug,
          revenue: Number(b.totalPrice), // Number(): درع Phase L
          bookings: 1,
        });
      }
    }

    // الترتيب تنازلياً بالإيراد (كما في المانح)
    const categories = Array.from(categoryMap.values()).sort(
      (a, b) => b.revenue - a.revenue
    );

    const totalRevenue = categories.reduce((sum, c) => sum + c.revenue, 0);
    const totalBookings = categories.reduce((sum, c) => sum + c.bookings, 0);

    return NextResponse.json({
      periodDays: days,
      startDate: algiersDayKey(startDate),
      endDate: algiersDayKey(new Date()),
      totalRevenue,
      totalBookings,
      categories: categories.map((c) => ({
        ...c,
        revenuePercentage:
          totalRevenue > 0
            ? Math.round((c.revenue / totalRevenue) * 1000) / 10
            : 0,
      })),
    });
  } catch (e) {
    logger.error("api/analytics/admin/sales-report", "analytics sales-report GET error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "خطأ في جلب تقرير المبيعات" },
      { status: 500 }
    );
  }
}
