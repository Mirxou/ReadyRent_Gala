import { canManageVendorArea, isAdmin } from "@/lib/roles";
import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import {
  cancelBookingCore,
  releaseEscrowCore,
  transitionBookingStatusCore,
} from "@/lib/bookings/booking-core";

/**
 * لوحة عمل البائع/الكاشير — GET: إحصائيات المتجر + الطلبات (حجوزات منتجات
 * المتجر) + المنتجات. POST: إجراءات الكاشير (تأكيد/إتمام/إلغاء طلب،
 * إتاحة/تعطيل منتج، إفراج الضمان عند الإتمام).
 * الدخول محصور بدور vendor (أو admin للإشراف).
 */

import { BOOKING_STATUS_LABELS_AR as BOOKING_STATUS_LABELS } from "@/lib/status-labels";

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    if (!canManageVendorArea(user.role)) {
      return NextResponse.json(
        { error: "هذه اللوحة مخصّصة للبائعين" },
        { status: 403 }
      );
    }

    // البائع الحقيقي يُربط عبر userId؛ المدير يرى أول متجر (وضع إشراف).
    let vendor = await db.vendor.findFirst({ where: { userId: user.id } });
    if (!vendor && isAdmin(user.role)) {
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
    logger.error("api/api/vendors/dashboard", "vendor dashboard GET error:", { error: e instanceof Error ? e.message : String(e) });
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
    if (!canManageVendorArea(user.role)) {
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

    // ── إجراء: تغيير حالة طلب ── كل عمليات دورة الحجز تمر حصراً عبر
    // محرك booking-core الموحّد (نفس منطق مسارات /api/bookings/[id]/*):
    // لا ازدواجية في منطق الأعمال بين لوحة البائع ورحلة الزبون.
    if (action === "booking-status") {
      const { bookingId, status } = body ?? {};
      if (!bookingId || typeof status !== "string") {
        return NextResponse.json(
          { error: "بيانات الطلب غير صالحة" },
          { status: 400 }
        );
      }

      // ناتج النواة الموحّد → استجابة HTTP (واجهة اللوحة نفسها).
      const respondOutcome = (
        o: { ok: false; status: number; error: string } | ({ ok: true } & Record<string, unknown>)
      ) =>
        o.ok
          ? NextResponse.json(o)
          : NextResponse.json({ error: o.error }, { status: o.status });

      // الإتمام = تحرير الضمان الكامل (عمولة + دفعة بائع + إبرام عقد)
      if (status === "completed") {
        return respondOutcome(await releaseEscrowCore(user.id, String(bookingId)));
      }
      // الإلغاء = سياسة الاسترداد الحرفية + إعادة الوديعة
      if (status === "cancelled") {
        return respondOutcome(await cancelBookingCore(user.id, String(bookingId), ""));
      }
      // ما عداها = آلة الحالات (pending→confirmed→active)
      return respondOutcome(await transitionBookingStatusCore(user.id, String(bookingId), status));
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
    logger.error("api/api/vendors/dashboard", "vendor dashboard POST error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تنفيذ الإجراء" },
      { status: 500 }
    );
  }
}
