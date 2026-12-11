import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { canManageBooking } from "@/lib/booking-core";
import { computeRefundPolicy } from "@/lib/escrow";

/**
 * GET /api/bookings/[id] — تفاصيل الحجز الكاملة (حرفي من القديم):
 * المنتج + البائع + الدفعة + العقد + معاينة سياسة الإلغاء.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    const { id } = await params;

    const booking = await db.booking.findUnique({
      where: { id },
      include: {
        product: {
          select: {
            id: true,
            nameAr: true,
            name: true,
            primaryImage: true,
            pricePerDay: true,
            rating: true,
            vendorId: true,
          },
        },
        contracts: { orderBy: { createdAt: "desc" } },
        reviews: { where: { userId: user.id }, select: { id: true, rating: true, comment: true, status: true } },
      },
    });
    if (!booking) {
      return NextResponse.json({ error: "الحجز غير موجود" }, { status: 404 });
    }

    const authz = await canManageBooking(user.id, booking);
    if (!authz.allowed) {
      return NextResponse.json({ error: "غير مصرّح بالوصول لهذا الحجز" }, { status: 403 });
    }

    const payment = await db.payment.findFirst({
      where: { bookingId: id },
      orderBy: { createdAt: "desc" },
    });

    const vendor = booking.product?.vendorId
      ? await db.vendor.findUnique({
          where: { id: booking.product.vendorId },
          select: { id: true, nameAr: true, name: true, rating: true, isVerified: true, commissionRate: true },
        })
      : null;

    const policy = computeRefundPolicy(booking.startDate, booking.totalPrice);
    const deposit = payment ? Math.max(0, payment.amount - booking.totalPrice) : 0;
    const contract = booking.contracts[0] ?? null;

    return NextResponse.json({
      booking: {
        id: booking.id,
        productName: booking.productName,
        productImage: booking.productImage,
        startDate: booking.startDate,
        endDate: booking.endDate,
        totalPrice: booking.totalPrice,
        status: booking.status,
        escrowStatus: booking.escrowStatus,
        quantity: booking.quantity,
        size: booking.size,
        color: booking.color,
        notes: booking.notes,
        createdAt: booking.createdAt,
        hasInsurance: booking.hasInsurance,
      },
      product: booking.product
        ? {
            id: booking.product.id,
            nameAr: booking.product.nameAr ?? booking.product.name,
            primaryImage: booking.product.primaryImage,
            pricePerDay: booking.product.pricePerDay,
            rating: booking.product.rating,
          }
        : null,
      vendor: vendor
        ? {
            id: vendor.id,
            nameAr: vendor.nameAr ?? vendor.name,
            rating: vendor.rating,
            isVerified: vendor.isVerified,
            commissionRate: vendor.commissionRate,
          }
        : null,
      payment: payment
        ? {
            id: payment.id,
            amount: payment.amount,
            method: payment.method,
            status: payment.status,
            escrowStatus: payment.escrowStatus,
            createdAt: payment.createdAt,
          }
        : null,
      deposit,
      contract: contract
        ? {
            id: contract.id,
            status: contract.status,
            signedAt: contract.signedAt,
            hasHash: !!contract.contractHash,
          }
        : null,
      myReview: booking.reviews[0] ?? null,
      cancellationPolicy: policy,
      canCancel: ["pending", "confirmed", "active"].includes(booking.status) && policy.canCancel,
      viewerRole: authz.as,
    });
  } catch (e) {
    console.error("booking detail GET error:", e);
    return NextResponse.json({ error: "تعذّر تحميل تفاصيل الحجز" }, { status: 500 });
  }
}
