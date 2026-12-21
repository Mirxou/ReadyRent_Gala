import { isAdmin, VENDOR_AREA_ROLES } from "@/lib/roles";
import { requireRole } from "@/lib/auth-gate";
import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";

/**
 * لوحة عمل البائع/الكاشير — GET: إحصائيات المتجر + الطلبات (حجوزات منتجات
 * المتجر) + المنتجات.
 * إجراءات الكاشير (تأكيد/إتمام/إلغاء/إتاحة منتج) مسارات فرعية بيانية بدل
 * إجراء body.action: bookings/[id]/status، bookings/[id]/release-escrow،
 * bookings/[id]/cancel، products/[id]/availability — كلها تعبر محرك
 * booking-core الموحّد نفسه.
 * الدخول محصور بدور vendor (أو admin للإشراف).
 */

import { BOOKING_STATUS_LABELS_AR as BOOKING_STATUS_LABELS } from "@/lib/status-labels";

export async function GET(req: NextRequest) {
  try {
    const gate = await requireRole(req, ...VENDOR_AREA_ROLES);
    if (!gate.ok) return gate.response;
    const user = gate.user;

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
    logger.error("api/vendors/dashboard", "vendor dashboard GET error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل لوحة البائع" },
      { status: 500 }
    );
  }
}
