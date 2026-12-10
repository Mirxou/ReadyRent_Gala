import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";

/**
 * لوحة عمل البائع/الكاشير — GET: إحصائيات المتجر + الطلبات (حجوزات منتجات
 * المتجر) + المنتجات. POST: إجراءات الكاشير (تأكيد/إتمام/إلغاء طلب،
 * إتاحة/تعطيل منتج، إفراج الضمان عند الإتمام).
 * الدخول محصور بدور vendor (أو admin للإشراف).
 */

const BOOKING_STATUS_LABELS: Record<string, string> = {
  pending: "قيد الانتظار",
  confirmed: "مؤكّد",
  active: "جارٍ الآن",
  completed: "مكتمل",
  cancelled: "ملغى",
};

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    if (user.role !== "vendor" && user.role !== "admin") {
      return NextResponse.json(
        { error: "هذه اللوحة مخصّصة للبائعين" },
        { status: 403 }
      );
    }

    // البائع الحقيقي يُربط عبر userId؛ المدير يرى أول متجر (وضع إشراف).
    let vendor = await db.vendor.findFirst({ where: { userId: user.id } });
    if (!vendor && user.role === "admin") {
      vendor = await db.vendor.findFirst({ orderBy: { trustScore: "desc" } });
    }

    if (!vendor) {
      return NextResponse.json(
        { error: "لا يملك هذا الحساب متجراً مرتبطاً" },
        { status: 404 }
      );
    }

    const products = await db.product.findMany({
      where: { vendorId: vendor.id },
      orderBy: [{ isPremium: "desc" }, { rating: "desc" }],
      include: { category: true },
    });

    const [bookings, ratingAgg] = await Promise.all([
      db.booking.findMany({
        where: { productId: { in: products.map((p) => p.id) } },
        orderBy: { createdAt: "desc" },
        take: 40,
        include: {
          user: { select: { username: true, firstName: true, email: true } },
        },
      }),
      db.product.aggregate({
        where: { vendorId: vendor.id },
        _avg: { rating: true },
      }),
    ]);

    const completed = bookings.filter((b) => b.status === "completed");
    const active = bookings.filter(
      (b) =>
        b.status === "pending" ||
        b.status === "confirmed" ||
        b.status === "active"
    );

    return NextResponse.json({
      vendor: {
        id: vendor.id,
        nameAr: vendor.nameAr,
        name: vendor.name,
        city: vendor.city,
        rating: vendor.rating,
        trustScore: vendor.trustScore,
        commissionRate: vendor.commissionRate,
        isVerified: vendor.isVerified,
      },
      stats: {
        totalProducts: products.length,
        activeProducts: products.filter((p) => p.isAvailable).length,
        totalBookings: bookings.length,
        activeBookings: active.length,
        completedBookings: completed.length,
        revenue: completed.reduce((sum, b) => sum + b.totalPrice, 0),
        escrowHeld: bookings
          .filter((b) => b.escrowStatus === "held")
          .reduce((sum, b) => sum + b.totalPrice, 0),
        avgProductRating: ratingAgg._avg.rating ?? vendor.rating,
      },
      orders: bookings.map((b) => ({
        id: b.id,
        productName: b.productName,
        customer: b.user?.username || b.user?.firstName || b.user?.email || "زبون",
        startDate: b.startDate,
        endDate: b.endDate,
        totalPrice: b.totalPrice,
        status: b.status,
        statusAr: BOOKING_STATUS_LABELS[b.status] ?? b.status,
        escrowStatus: b.escrowStatus,
        hasInsurance: b.hasInsurance,
        quantity: b.quantity,
        createdAt: b.createdAt.toISOString(),
      })),
      products: products.map((p) => ({
        id: p.id,
        nameAr: p.nameAr,
        pricePerDay: p.pricePerDay,
        isAvailable: p.isAvailable,
        rating: p.rating,
        listingType: p.listingType,
        categoryName: p.category?.nameAr ?? null,
        primaryImage: p.primaryImage,
      })),
    });
  } catch (e) {
    console.error("vendor dashboard GET error:", e);
    return NextResponse.json(
      { error: "تعذّر تحميل لوحة البائع" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    if (user.role !== "vendor" && user.role !== "admin") {
      return NextResponse.json(
        { error: "هذه الإجراءات مخصّصة للبائعين" },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => null);
    const action = body?.action as string | undefined;
    if (!action) {
      return NextResponse.json({ error: "إجراء مفقود" }, { status: 400 });
    }

    const vendor = await db.vendor.findFirst({ where: { userId: user.id } });
    if (!vendor) {
      return NextResponse.json(
        { error: "لا يملك هذا الحساب متجراً مرتبطاً" },
        { status: 404 }
      );
    }

    // ── إجراء: تغيير حالة طلب (تأكيد/تشغيل/إتمام/إلغاء) ──
    if (action === "booking-status") {
      const { bookingId, status } = body ?? {};
      const validStatuses = [
        "pending",
        "confirmed",
        "active",
        "completed",
        "cancelled",
      ];
      if (!bookingId || !validStatuses.includes(status)) {
        return NextResponse.json(
          { error: "بيانات الطلب غير صالحة" },
          { status: 400 }
        );
      }

      // الطلب يجب أن يخصّ منتجاً من منتجات هذا المتجر فقط.
      const storeProducts = await db.product.findMany({
        where: { vendorId: vendor.id },
        select: { id: true },
      });
      const booking = await db.booking.findFirst({
        where: {
          id: bookingId,
          productId: { in: storeProducts.map((p) => p.id) },
        },
      });
      if (!booking) {
        return NextResponse.json(
          { error: "الطلب غير موجود في متجرك" },
          { status: 404 }
        );
      }

      // الإتمام يُفرج الضمان تلقائياً؛ الإلغاء يُعيده للزبون.
      let escrowStatus = booking.escrowStatus;
      if (status === "completed" && booking.escrowStatus === "held") {
        escrowStatus = "released";
      } else if (status === "cancelled" && booking.escrowStatus === "held") {
        escrowStatus = "refunded";
      }

      const updated = await db.booking.update({
        where: { id: booking.id },
        data: { status, escrowStatus },
      });

      // سجل حركة محفظة للزبون عند الإفراج/الاسترداد (شفافية مالية).
      if (escrowStatus !== booking.escrowStatus && booking.userId) {
        const type =
          escrowStatus === "released" ? "ESCROW_RELEASED" : "ESCROW_REFUNDED";
        await db.transaction
          .create({
            data: {
              userId: booking.userId,
              type,
              amount: booking.totalPrice,
              referenceId: booking.id,
              note:
                escrowStatus === "released"
                  ? "إفراج الضمان — إتمام الطلب"
                  : "استرداد الضمان — إلغاء الطلب",
            },
          })
          .catch(() => {});
      }

      return NextResponse.json({
        ok: true,
        booking: {
          id: updated.id,
          status: updated.status,
          statusAr: BOOKING_STATUS_LABELS[updated.status] ?? updated.status,
          escrowStatus: updated.escrowStatus,
        },
      });
    }

    // ── إجراء: إتاحة/تعطيل منتج ──
    if (action === "toggle-product") {
      const { productId } = body ?? {};
      const product = await db.product.findFirst({
        where: { id: productId, vendorId: vendor.id },
      });
      if (!product) {
        return NextResponse.json(
          { error: "المنتج غير موجود في متجرك" },
          { status: 404 }
        );
      }
      const updated = await db.product.update({
        where: { id: product.id },
        data: { isAvailable: !product.isAvailable },
      });
      return NextResponse.json({
        ok: true,
        productId: updated.id,
        isAvailable: updated.isAvailable,
      });
    }

    return NextResponse.json({ error: "إجراء غير معروف" }, { status: 400 });
  } catch (e) {
    console.error("vendor dashboard POST error:", e);
    return NextResponse.json(
      { error: "تعذّر تنفيذ الإجراء" },
      { status: 500 }
    );
  }
}
