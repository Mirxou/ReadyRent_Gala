import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";
import { computeDepositHeld, countDays } from "@/lib/payments/escrow";
import {
  createChargilyCheckout,
  isChargilyConfigured,
} from "@/lib/payments/chargily";

/**
 * POST /api/payments/chargily/checkout — نقل من القديم مع تكيفين:
 *   1) التحقق من ملكية الحجز + المبلغ الخادمي (منع تلاعب السعر)
 *   2) إن لم يُهيّأ Chargily (CHARGILY_API_KEY غائب) → استجابة
 *      wallet_fallback تجعل العميل يسدد من المحفظة — نفس الحالة النهائية.
 */
export async function POST(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    const body = await req.json().catch(() => null);
    const bookingId =
      typeof body?.bookingId === "string" ? body.bookingId : "";
    if (!bookingId) {
      return NextResponse.json(
        { error: "معرف الحجز مطلوب" },
        { status: 400 }
      );
    }

    const booking = await db.booking.findUnique({
      where: { id: bookingId },
      select: {
        userId: true,
        productName: true,
        status: true,
        totalPrice: true,
        startDate: true,
        endDate: true,
        quantity: true,
        product: { select: { depositAmount: true, pricePerDay: true } },
      },
    });

    if (!booking) {
      return NextResponse.json(
        { error: "الحجز غير موجود" },
        { status: 404 }
      );
    }
    if (booking.userId !== user.id) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 403 });
    }
    if (booking.status !== "pending") {
      return NextResponse.json(
        { error: "هذا الحجز غير قابل للدفع" },
        { status: 400 }
      );
    }

    // ── وضع عدم التهيئة: تحول سلس إلى السداد من المحفظة ──
    if (!isChargilyConfigured()) {
      return NextResponse.json(
        {
          mode: "wallet_fallback",
          error:
            "بوابة Chargily غير مهيّأة في هذه البيئة — استخدم السداد من المحفظة",
          fallbackUrl: `/api/bookings/${bookingId}/pay`,
        },
        { status: 503 }
      );
    }

    // ── المبلغ الخادمي (كراء + وديعة — الوديعة تُحتجز مع الكراء) ──
    const rentalBasis =
      booking.product?.pricePerDay && booking.startDate && booking.endDate
        ? booking.product.pricePerDay *
          countDays(
            new Date(booking.startDate),
            new Date(booking.endDate)
          ) *
          (booking.quantity || 1)
        : 0;
    const depositHeld = computeDepositHeld(
      booking.product?.depositAmount,
      rentalBasis
    );
    const safeAmount = booking.totalPrice + depositHeld;

    const me = await db.user.findUnique({
      where: { id: user.id },
      select: { firstName: true, lastName: true, email: true, phone: true },
    });

    const baseUrl =
      process.env.NEXT_PUBLIC_BASE_URL || "https://standardrent.dz";

    const payment = await db.payment.create({
      data: {
        userId: user.id,
        bookingId,
        amount: safeAmount,
        method: "card",
        status: "pending",
        escrowStatus: "none",
      },
    });

    const result = await createChargilyCheckout({
      amount: safeAmount,
      paymentId: payment.id,
      bookingId,
      description: `إيجار: ${booking.productName || "خدمة إيجار"}`,
      customerName: me
        ? `${me.firstName || ""} ${me.lastName || ""}`.trim() || undefined
        : undefined,
      customerEmail: me?.email ?? undefined,
      customerPhone: me?.phone ?? undefined,
      successUrl: `${baseUrl}/checkout?status=success&payment_id=${payment.id}`,
      failureUrl: `${baseUrl}/checkout?status=failed&payment_id=${payment.id}`,
    });

    if (!result.ok) {
      await db.payment
        .update({ where: { id: payment.id }, data: { status: "failed" } })
        .catch((e) => logger.error("payments", "payment failed-marker update failed", { error: e instanceof Error ? e.message : String(e) }));
      return NextResponse.json(
        { error: "فشل إنشاء عملية الدفع", code: result.code },
        { status: 502 }
      );
    }

    await db.payment.update({
      where: { id: payment.id },
      data: {
        providerPaymentId: result.checkoutId,
        redirectUrl: result.checkoutUrl,
        requires3DSecure: true, // CIB دائماً 3D Secure
      },
    });

    return NextResponse.json({
      paymentId: payment.id,
      checkoutUrl: result.checkoutUrl,
      checkoutId: result.checkoutId,
      amount: safeAmount,
      rentAmount: booking.totalPrice,
      depositAmount: depositHeld,
    }, { status: 201 });
  } catch (e) {
    logger.error("api/payments/chargily/checkout", "chargily checkout error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "خطأ داخلي في بوابة الدفع" },
      { status: 500 }
    );
  }
}
