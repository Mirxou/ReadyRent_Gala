import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { isChargilyConfigured } from "@/lib/payments/chargily";
import { settlePaymentToWallet } from "@/lib/payments/settle";

/**
 * POST /api/wallet/topup/confirm — محاكاة حدث البوابة في بيئة
 * الاختبار فقط (Chargily غير مهيّأة). بالبطاقة المُهيّأة → رفض قاطع:
 * التأكيد لا يكون إلا webhook موقّعة — لا استثناء ولا مسار موازٍ.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "سجّل الدخول لإتمام التعبئة" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const paymentId = typeof body?.paymentId === "string" ? body.paymentId : "";

    if (!paymentId) {
      return NextResponse.json({ error: "معرّف الدفعة مطلوب" }, { status: 400 });
    }

    const payment = await db.payment.findUnique({
      where: { id: paymentId },
      select: { id: true, userId: true, method: true, status: true, amount: true },
    });

    if (!payment || payment.userId !== user.id) {
      return NextResponse.json({ error: "دفعة غير موجودة أو غير مصرّح بها" }, { status: 404 });
    }
    if (payment.status !== "pending") {
      return NextResponse.json(
        { error: `هذه الدفعة ليست قائمة التأكيد (الحالة: ${payment.status})` },
        { status: 409 }
      );
    }

    // البوابة مُهيّأة: التأكيد اليدوي ممنوع — webhook موقّعة حصراً
    if (isChargilyConfigured()) {
      return NextResponse.json(
        { error: "دفعة البطاقة تُسوّى حصراً عبر webhook Chargily الموقّعة — التأكيد اليدوي ممنوع" },
        { status: 409 }
      );
    }
    // CI-TESTS (CI-FIX): نفس بواب topup — راية PAYMENT_GATEWAY_SANDBOX=1
    // تسمح بتسوية المحاكاة تحت runtime إنتاجي في CI حصراً (والبوابة
    // غير مهيّأة هنا أصلاً وإلا لَرُدّ 409 أعلاه). الإنتاج الحقيقي
    // بلا الراية يفشل صريحاً 503 كما كان.
    if (
      process.env.NODE_ENV === "production" &&
      process.env.PAYMENT_GATEWAY_SANDBOX !== "1"
    ) {
      return NextResponse.json(
        { error: "بوابة Chargily غير مهيّأة — لا محاكاة في الإنتاج" },
        { status: 503 }
      );
    }

    const result = await settlePaymentToWallet(payment.id, {
      source: "sandbox_card",
    });
    if (result.outcome !== "settled") {
      return NextResponse.json(
        { error: "تعذّر تسوية الدفعة — قد تكون معالجة سلفاً", code: result.outcome },
        { status: 409 }
      );
    }
    return NextResponse.json({
      mode: "sandbox_card_settled",
      paymentId: payment.id,
      walletBalance: result.walletBalance,
    });
  } catch (e) {
    logger.error("api/api/wallet/topup/confirm", "wallet topup confirm error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ error: "تعذّر تأكيد التعبئة" }, { status: 500 });
  }
}
