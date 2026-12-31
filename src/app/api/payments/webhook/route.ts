import { NextResponse } from "next/server";
import { logger, errorMessage, bestEffort } from "@/lib/logger";
import { formatDZD } from "@/lib/dzd";
import { db } from "@/lib/db";
import { verifyChargilyWebhookSignature } from "@/lib/payments/chargily";
import { ensureContract } from "@/lib/bookings/booking-core";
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

    // استخلاص متحقَّق — بلا قصّ على مسار المال: typeof لكل حقل،
    // والشاذ يؤول إلى قيمه الآمنة («unknown»/السلسلة الفارغة) حرفياً
    const eventType =
      typeof event.type === "string" ? event.type : "unknown";
    const eventData =
      event.data && typeof event.data === "object" && !Array.isArray(event.data)
        ? (event.data as Record<string, unknown>)
        : undefined;
    const checkoutId =
      typeof eventData?.id === "string" ? eventData.id : "";
    const checkoutStatus =
      typeof eventData?.status === "string" ? eventData.status : "";
    const metadata =
      eventData?.metadata &&
      typeof eventData.metadata === "object" &&
      !Array.isArray(eventData.metadata)
        ? (eventData.metadata as Record<string, string>)
        : undefined;
    const paymentId =
      typeof metadata?.payment_id === "string" ? metadata.payment_id : "";
    const _bookingId =
      typeof metadata?.booking_id === "string" ? metadata.booking_id : ""; // للمعلومات فقط — التوجيه بغرض الدفعة
    const purpose =
      typeof metadata?.purpose === "string" ? metadata.purpose : "";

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
        typeof eventData?.amount === "number" ? eventData.amount : undefined;
      if (eventAmount !== undefined && eventAmount !== Number(payment.amount)) { // Number(): درع Phase L
        logger.error(
          "api/payments/webhook",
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
      payment.status !== "failed" &&
      payment.status !== "completed"
    ) {
      // W-1 (إصلاح الانقلاب خارج الترتيب): تسليمات البوابة قد تصل خارج
      // الترتيب — «checkout.failed» متأخرة بعد «checkout.paid» لا يجوز أن
      // تقلب دفعة مكتملة (مال وصل فعلاً واحتُجِز) إلى failed، فيبقى المال
      // محتجزاً والسجل «فاشلاً» (العتامة المالية التي رصدها التدقيق الحي).
      // حارس القراءة + updateMany بشرط الحالة ذاته داخل الكتابة: أول
      // كاتب يربح، والمنتهية (completed/failed) لا تُلمَس إطلاقاً.
      await db.payment
        .updateMany({
          where: { id: payment.id, status: { notIn: ["completed", "failed"] } },
          data: { status: "failed" },
        })
        .catch(bestEffort("payments", "payment failed-marker update failed"));
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    logger.error("api/payments/webhook", "webhook error:", { error: error instanceof Error ? error.message : String(error) });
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
// SEC-WEBHOOK (M-7): كل شيء الآن داخل معاملة واحدة — الاستئثار الذرّي
// + تحديث الحجز + سجلات الدفتر + الإشعار. إن فشلت أي خطوة تتراجع
// المعاملة كاملة، فلا يبقى العميل دافعاً والحجز معلقاً، وإعادة
// التسليم من البوابة تعيد المحاولة بنجاح.
// ═══════════════════════════════════════════════════════════════
async function handlePaymentSuccess(paymentId: string, bookingId: string | null) {
  let notifiedUserId: string | null = null;
  await db.$transaction(async (tx) => {
    // استئثار ذرّي — تسليمات webhook المتزامنة/المكرّرة: الأولى تكسب
    // الشرط وتنفّذ الآثار الجانبية، والبقية تكتشف count=0 وتنسحب.
    const claimed = await tx.payment.updateMany({
      where: { id: paymentId, status: { not: "completed" } },
      data: { status: "completed", escrowStatus: "held" },
    });
    if (claimed.count === 0) return;

    if (!bookingId) return;

    // حارس الحجز: لا نعيد تأكيد حجز سبق أن غيّرت حالته (ملغى/مكتمل/
    // مؤكد عبر سكة أخرى) — الحجز pending فقط ينتقل إلى confirmed.
    await tx.booking.updateMany({
      where: { id: bookingId, status: "pending" },
      data: { status: "confirmed", escrowStatus: "held" },
    });

    const payment = await tx.payment.findUnique({
      where: { id: paymentId },
      select: { userId: true, amount: true },
    });

    if (!payment?.userId) return;
    notifiedUserId = payment.userId;

    await tx.transaction
      .createMany({
        data: [
          {
            userId: payment.userId,
            type: "EXPENDITURE",
            amount: Number(payment.amount), // Number(): درع Phase L — bigint على PG
            referenceId: bookingId,
            note: `دفع حجز #${bookingId} — عبر Chargily Pay`,
          },
          {
            userId: payment.userId,
            type: "ESCROW_HELD",
            amount: Number(payment.amount),
            referenceId: bookingId,
            note: `احتجاز ${formatDZD(Number(payment.amount))} في الضمان لحجز #${bookingId}`,
          },
        ],
      });
      // بلا catch: فشل قيد الدفتر يتراجع به المعاملة كاملة (ادعاء M-7) —
      // قيد الدفتر مال وليس إشعاراً (سياسة AGENTS.md).

  });

  // سياسة الإشعارات المالية (AGENTS.md): best-effort خارج المعاملة —
  // الإشعار ليس مالاً؛ فشله لا يُبطل التسوية، والفشل يُسجَّل بلا صمت.
  if (notifiedUserId) {
    await db.notification
      .create({
        data: {
          userId: notifiedUserId,
          type: "financial",
          title: "تم تأكيد الدفع",
          message:
            "تم استلام دفع حجزك بنجاح. المبلغ محتجز في الضمان السيادي حتى تأكيد الاستلام — مسودة عقدك جاهزة للتوقيع.",
        },
      })
      .catch((e) =>
        logger.error("api/webhook notification failed for payment " + paymentId, errorMessage(e))
      );
  }

  // مسودة العقد (إن لم توجد — إنشاء الحجز الحديث يضمنها أصلاً)
  if (bookingId) await ensureContract(bookingId).catch((e) => logger.error("api/ensureContract failed for " + bookingId, errorMessage(e)));
}
