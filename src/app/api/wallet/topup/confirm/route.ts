import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { isChargilyConfigured } from "@/lib/chargily";
import { isEccpLive, isValidTransferRef } from "@/lib/payments/eccp";
import { settlePaymentToWallet } from "@/lib/payments/settle";

/**
 * POST /api/wallet/topup/confirm — تأكيد المزوّد لتعبئة قائمة.
 *  • e-CCP: تسجيل وصل التحويل. وضع تجريبي → تسوية تلقائية محاكاة؛
 *    وضع live → تبقى pending حتى تحقق الإدارة من كشف الحساب البريدي.
 *  • بطاقة sandbox (Chargily غير مهيّأة، بيئة اختبار فقط): محاكاة حدث
 *    المزوّد عبر نفس مسار التسوية. بالبطاقة المُهيّأة → رفض قاطع:
 *    التأكيد لا يكون إلا webhook موقّعة.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "سجّل الدخول لإتمام التعبئة" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const paymentId = typeof body?.paymentId === "string" ? body.paymentId : "";
    const transferRef =
      typeof body?.transferRef === "string" ? body.transferRef.trim() : "";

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

    // ─────────── e-CCP: وصل التحويل البريدي ───────────
    if (payment.method === "eccp") {
      if (!isValidTransferRef(transferRef)) {
        return NextResponse.json(
          { error: "أدخل رقم وصل التحويل كما يظهر في إشعار BaridiMob أو وصل مكتب البريد" },
          { status: 400 }
        );
      }

      if (isEccpLive()) {
        // وضع حقيقي: الوصل يُسجَّل والقيد معلّق حتى تحقق الإدارة
        await db.payment.update({
          where: { id: payment.id, status: "pending" },
          data: { transferRef },
        });
        await db.notification.create({
          data: {
            userId: user.id,
            type: "financial",
            title: "وصل التحويل قيد التحقق",
            message: `تعلّمنا وصل ${transferRef} لدفعة ${payment.amount.toLocaleString("ar-DZ")} دج — يُضاف الرصيد بعد مطابقة كشف الحساب البريدي.`,
          },
        });
        return NextResponse.json({ mode: "eccp_manual_review", paymentId: payment.id });
      }

      const result = await settlePaymentToWallet(payment.id, {
        source: "eccp_auto",
        transferRef,
      });
      if (result.outcome !== "settled") {
        return NextResponse.json(
          { error: "تعذّر تسوية الدفعة — قد تكون معالجة سلفاً", code: result.outcome },
          { status: 409 }
        );
      }
      return NextResponse.json({
        mode: "eccp_auto_settled",
        paymentId: payment.id,
        walletBalance: result.walletBalance,
      });
    }

    // ─────────── بطاقة: تأكيد يدوي ممنوع إذا البوابة مُهيّأة ───────────
    if (isChargilyConfigured()) {
      return NextResponse.json(
        { error: "دفعة البطاقة تُسوّى حصراً عبر webhook Chargily الموقّعة — التأكيد اليدوي ممنوع" },
        { status: 409 }
      );
    }
    if (process.env.NODE_ENV === "production") {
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
    console.error("wallet topup confirm error:", e);
    return NextResponse.json({ error: "تعذّر تأكيد التعبئة" }, { status: 500 });
  }
}
