import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { isStaff } from "@/lib/roles";

/**
 * GET /api/analytics/products/top-products?metric=revenue — أفضل عشرة
 * منتجات (منقول حرفياً من
 * _legacy_app/api/analytics/products/top-products (سابقاً top_products)). جمهور المانح كل مستخدم
 * موثّق بجلسة (بلا قيد دور)، فأبقينا بوابة الجلسة كما هي. الحساب (كما في
 * المانح):
 *   - لكل منتج: عدد الحجوزات المكتملة (_count) + مجموع أسعارها (totalPrice)
 *   - الترتيب حسب المقياس المطلوب: revenue (الافتراضي) أو bookings أو
 *     rating، ثم الاقتصار على أول 10
 * الشكل: [{ id, nameAr, bookings, revenue, rating }] — المبالغ بالدينار
 * الجزائري الكامل.
 *
 * العتبة موحّدة مع أشقائها في analytics/admin (لوحة نبض النظام هي
 * مستدعيها الوحيد): isStaff حصراً — الإيرادات لكل منتج بيانات إدارة
 * لا تُعرض لأي مستخدم مصادق.
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    if (!isStaff(user.role)) {
      return NextResponse.json(
        { error: "تحليلات المنصة للطاقم والإدارة فقط" },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const metric = searchParams.get("metric") || "revenue";

    // كل المنتجات مع مجاميع حجوزاتها المكتملة (منطق المانح حرفياً)
    const products = await db.product.findMany({
      include: {
        bookings: {
          select: { totalPrice: true },
          where: { status: "completed" },
        },
        _count: {
          select: { bookings: { where: { status: "completed" } } },
        },
      },
    });

    const enriched = products.map((p) => ({
      id: p.id,
      nameAr: p.nameAr,
      bookings: p._count.bookings,
      revenue: p.bookings.reduce((sum, b) => sum + b.totalPrice, 0),
      rating: p.rating,
    }));

    const sorted = enriched.sort((a, b) => {
      if (metric === "bookings") return b.bookings - a.bookings;
      if (metric === "rating") return b.rating - a.rating;
      return b.revenue - a.revenue; // الافتراضي: الإيراد
    });

    return NextResponse.json(sorted.slice(0, 10));
  } catch (e) {
    console.error("analytics top-products GET error:", e);
    return NextResponse.json(
      { error: "خطأ في جلب المنتجات الأكثر مبيعاً" },
      { status: 500 }
    );
  }
}
