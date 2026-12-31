import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";
import { resolveBookingAccess } from "@/lib/bookings/booking-access";
import { computeRefundPolicy, computeDepositHeld } from "@/lib/payments/escrow";

/**
 * GET /api/bookings/[id]/cancellation-policy — سياسة إلغاء الحجز (من القديم):
 * نسبة الاسترداد حسب التوقيت المتبقي + الوديعة تُعاد كاملة دائمًا.
 * القرار حساب خادمي — لا ثقة بطابع زمني من العميل.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;
    const { id } = await params;

    const booking = await db.booking.findUnique({
      where: { id },
      include: { product: { select: { depositAmount: true } } },
    });
    if (!booking) {
      return NextResponse.json({ error: "الحجز غير موجود" }, { status: 404 });
    }

    const authz = await resolveBookingAccess(user.id, booking);
    if (!authz.allowed) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 403 });
    }

    const policy = computeRefundPolicy(booking.startDate, Number(booking.totalPrice));
    const payment = await db.payment.findFirst({
      where: { bookingId: booking.id },
      orderBy: { createdAt: "desc" },
    });
    const depositHeld = payment
      ? Math.max(0, Number(payment.amount) - Number(booking.totalPrice))
      : computeDepositHeld(Number(booking.product?.depositAmount ?? 0), Number(booking.totalPrice));

    return NextResponse.json({
      policy: {
        ...policy,
        depositReturn: depositHeld, // الوديعة تُعاد كاملة دائمًا (ميزة الجديد)
        refundTotal: policy.refundAmount + depositHeld,
      },
      status: booking.status,
      escrowStatus: booking.escrowStatus,
      cancellable:
        ["pending", "confirmed", "active"].includes(booking.status) && policy.canCancel,
    });
  } catch (e) {
    logger.error("api/bookings/[id]/cancellation-policy", "cancellation-policy GET error:", { error: errorMessage(e) });
    return NextResponse.json({ error: "تعذّر حساب سياسة الإلغاء" }, { status: 500 });
  }
}
