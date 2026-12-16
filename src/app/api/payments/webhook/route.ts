import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { verifyChargilyWebhookSignature } from "@/lib/chargily";
import { ensureContract } from "@/lib/booking-core";
import { settlePaymentToWallet } from "@/lib/payments/settle";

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
    const _bookingId = metadata?.booking_id || ""; // للمعلومات فقط — التوجيه بغرض الدفعة
    const purpose = metadata?.purpose || "";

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

    // 6) التنفيذ حسب حالة الجلسة — التوجيه بغرض الدفعة:
    //    wallet_topup → مسار تسوية المحفظة الموحد، وإلا مسار الحجز
    // SEC-VICTORY (M-4): حارس مبلغ defense-in-depth — مبلغ الحدث إن وُجد
    // يجب أن يطابق مبلغ الدفعة المسجل (المبالغ كلها خادمية المصدر، لكن
    // المطابقة تلتقط أي انحراف مستقبلي في البوابة/التكامل). عند الاختلاف:
    // لا تنفيذ + سجل تدقيق — وليس استنزافاً صامتاً.
    if (
      checkoutStatus === "paid" &&
      payment.status !== "completed"
    ) {
      const eventAmount =
        (eventData?.amount as number | undefined) ?? undefined;
      if (eventAmount !== undefined && eventAmount !== payment.amount) {
        console.error(
          `webhook amount mismatch: event=${eventAmount} payment=${payment.amount} id=${payment.id}`
        );
        return NextResponse.json({ error: "AMOUNT_MISMATCH" }, { status: 400 });
      }

      if (!payment.bookingId || purpose === "wallet_topup") {
        await handleWalletTopupSuccess(payment.id);
      } else {
        await handlePaymentSuccess(payment.id, payment.bookingId);
      }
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
// تعبئة المحفظة (wallet_topup): التسوية عبر المسار الموحد المُدقَّق —
// webhook موقّعة → settlePaymentToWallet (ذاته وidempotent) — لا قيد يدها
// ═══════════════════════════════════════════════════════════════
async function handleWalletTopupSuccess(paymentId: string) {
  await settlePaymentToWallet(paymentId, { source: "chargily_webhook" });
}

// ═══════════════════════════════════════════════════════════════
// الأثر الجانبي: نجاح دفع الحجز (مرآة الدفع من المحفظة — بلا خصم محفظة)
// ═══════════════════════════════════════════════════════════════
async function handlePaymentSuccess(paymentId: string, bookingId: string | null) {
  // SEC-VICTORY-V2: استئثار ذرّي — نمط settle.ts نفسه. تسليمات
  // webhook المتزامنة/المكرّرة: الأولى تكسب الشرط وتنفّذ الآثار
  // الجانبية، والبقية تكتشف count=0 وتنسحب — لا قيود محاسبية
  // مزدوجة ولا إشعارات مكررة.
  const claimed = await db.payment.updateMany({
    where: { id: paymentId, status: { not: "completed" } },
    data: { status: "completed", escrowStatus: "held" },
  });
  if (claimed.count === 0) return;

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
