import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { verifyChargilyWebhookSignature } from "@/lib/chargily";
import { ensureContract } from "@/lib/booking-core";

/**
 * POST /api/payments/webhook — أحداث Chargily Pay (نقل من القديم).
 * يقرأ الجسم الخام أولاً لتحقق HMAC ثم يطابق الدفعة عبر
 * metadata.payment_id أو providerPaymentId.
 */
export const runtime = "nodejs";

export async function POST(request: Request) {
  let rawBody: Buffer;

  try {
    // 1) الجسم الخام أولاً — مطلوب لتحقق التوقيع
    rawBody = Buffer.from(await request.text());

    // 2) تحقق التوقيع
    const signature = request.headers.get("signature") || "";
    if (!signature) {
      return NextResponse.json({ error: "MISSING_SIGNATURE" }, { status: 400 });
    }
    if (!verifyChargilyWebhookSignature(rawBody, signature)) {
      return NextResponse.json({ error: "INVALID_SIGNATURE" }, { status: 403 });
    }

    // 3) تحليل الحمولة المتحققة
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(rawBody.toString("utf-8"));
    } catch {
      return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
    }

    const eventType = (event.type as string) || "unknown";
    const eventData = event.data as Record<string, unknown> | undefined;
    const checkoutId = (eventData?.id as string) || "";
    const checkoutStatus = (eventData?.status as string) || "";
    const metadata = eventData?.metadata as Record<string, string> | undefined;
    const paymentId = metadata?.payment_id || "";
    const bookingId = metadata?.booking_id || "";

    // 4) معالجة أحداث الدفع فقط
    if (!eventType.startsWith("checkout")) {
      return NextResponse.json({ received: true });
    }

    // 5) إيجاد الدفعة الداخلية
    const payment = paymentId
      ? await db.payment.findUnique({ where: { id: paymentId } })
      : await db.payment.findFirst({ where: { providerPaymentId: checkoutId } });

    if (!payment) {
      // إقرار بالاستلام لمنع إعادة المحاولات
      return NextResponse.json({ received: true });
    }

    // 6) التنفيذ حسب حالة الجلسة
    if (checkoutStatus === "paid" && payment.status !== "completed") {
      await handlePaymentSuccess(payment.id, payment.bookingId ?? bookingId ?? null);
    } else if (
      (checkoutStatus === "failed" || checkoutStatus === "canceled") &&
      payment.status !== "failed"
    ) {
      await db.payment
        .update({ where: { id: payment.id }, data: { status: "failed" } })
        .catch(() => {});
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error("webhook error:", error);
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}

// ═══════════════════════════════════════════════════════════════
// الأثر الجانبي: نجاح الدفع (مرآة الدفع من المحفظة — بلا خصم محفظة)
// ═══════════════════════════════════════════════════════════════
async function handlePaymentSuccess(paymentId: string, bookingId: string | null) {
  await db.payment.update({
    where: { id: paymentId },
    data: { status: "completed", escrowStatus: "held" },
  });

  if (!bookingId) return;

  await db.booking.update({
    where: { id: bookingId },
    data: { status: "confirmed", escrowStatus: "held" },
  });

  const payment = await db.payment.findUnique({
    where: { id: paymentId },
    select: { userId: true, amount: true },
  });

  if (!payment?.userId) return;

  await db.transaction
    .createMany({
      data: [
        {
          userId: payment.userId,
          type: "EXPENDITURE",
          amount: payment.amount,
          referenceId: bookingId,
          note: `دفع حجز #${bookingId} — عبر Chargily Pay`,
        },
        {
          userId: payment.userId,
          type: "ESCROW_HELD",
          amount: payment.amount,
          referenceId: bookingId,
          note: `احتجاز ${payment.amount.toLocaleString("ar-DZ")} دج في الضمان لحجز #${bookingId}`,
        },
      ],
    })
    .catch(() => {});

  await db.notification
    .create({
      data: {
        userId: payment.userId,
        type: "financial",
        title: "تم تأكيد الدفع",
        message:
          "تم استلام دفع حجزك بنجاح. المبلغ محتجز في الضمان السيادي حتى تأكيد الاستلام — مسودة عقدك جاهزة للتوقيع.",
      },
    })
    .catch(() => {});

  // مسودة العقد (إن لم توجد — إنشاء الحجز الحديث يضمنها أصلاً)
  await ensureContract(bookingId).catch(() => null);
}
