import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { isChargilyConfigured, createChargilyCheckout } from "@/lib/chargily";
import { getEccpAccount, generateEccpReference } from "@/lib/payments/eccp";

const MIN_TOPUP = 500;
const MAX_TOPUP = 100_000; // سقف الدفعة الواحدة

/**
 * POST /api/wallet/topup — بدء تعبئة عبر المزوّد المختص فقط.
 * ── مبدأ قضبان الدفع: هذا المسار لا يقيد رصيداً إطلاقاً ──
 * الدفعة تُفتح pending ثم لا تُسوّى إلا عبر حدث المزوّد:
 *   • بطاقة CIB/EDAHABIA → checkout_url من Chargily → webhook موقّعة
 *   • حوالة بريدية e-CCP → حساب المنصة + مرجع فريد → وصل تحويل
 * بطاقة بلا مفتاح في بيئة الاختبار → جلسة محاكاة مصنّفة (confirm
 * منفصل يمر بنفس مسار التسوية). في الإنتاج بلا مفتاح → فشل صريح.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "سجّل الدخول لتعبئة المحفظة" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const amount = Number(body?.amount ?? 0);
    const method = body?.method === "eccp" ? "eccp" : body?.method === "card" ? "card" : "";

    if (!Number.isInteger(amount) || amount < MIN_TOPUP || amount > MAX_TOPUP) {
      return NextResponse.json(
        { error: `المبلغ يجب أن يكون بين ${MIN_TOPUP.toLocaleString("ar-DZ")} و ${MAX_TOPUP.toLocaleString("ar-DZ")} دج` },
        { status: 400 }
      );
    }
    if (!method) {
      return NextResponse.json(
        { error: "اختر وسيلة التعبئة: بطاقة (card) أو حوالة بريدية (eccp)" },
        { status: 400 }
      );
    }

    // ─────────── القضيب البريدي e-CCP ───────────
    if (method === "eccp") {
      const account = getEccpAccount();
      if (!account) {
        return NextResponse.json(
          { error: "القضيب البريدي e-CCP غير مهيّأ في هذه البيئة" },
          { status: 503 }
        );
      }
      const reference = generateEccpReference();
      const payment = await db.payment.create({
        data: {
          userId: user.id,
          amount,
          method: "eccp",
          status: "pending",
          escrowStatus: null,
          providerPaymentId: reference,
        },
      });
      return NextResponse.json({
        mode: "eccp_instructions",
        paymentId: payment.id,
        amount,
        eccp: {
          reference,
          holder: account.holder,
          accountNumber: account.accountNumber,
          ripKey: account.ripKey,
          railMode: account.mode,
          note:
            account.mode === "live"
              ? "حوّل المبلغ عبر BaridiMob أو مكتب البريد بوضع المرجع في البيان، ثم قدّم رقم وصل التحويل — يُضاف الرصيد بعد تحقق الإدارة من كشف الحساب."
              : "بيئة تجريبية: حوّل وهمياً بوضع المرجع في البيان ثم قدّم أي رقم وصل — التحقق تلقائي محاكى.",
        },
      });
    }

    // ─────────── قضيب البطاقة Chargily ───────────
    if (isChargilyConfigured()) {
      const me = await db.user.findUnique({
        where: { id: user.id },
        select: { firstName: true, lastName: true, email: true, phone: true },
      });
      const payment = await db.payment.create({
        data: {
          userId: user.id,
          amount,
          method: "card",
          status: "pending",
          escrowStatus: null,
        },
      });
      const baseUrl =
        process.env.NEXT_PUBLIC_BASE_URL || new URL(req.url).origin;
      const result = await createChargilyCheckout({
        amount,
        paymentId: payment.id,
        bookingId: "",
        description: `تعبئة محفظة STANDARD.Rent — ${amount} دج`,
        purpose: "wallet_topup",
        customerName: me
          ? `${me.firstName || ""} ${me.lastName || ""}`.trim() || undefined
          : undefined,
        customerEmail: me?.email ?? undefined,
        customerPhone: me?.phone ?? undefined,
        successUrl: `${baseUrl}/?topup=success&payment_id=${payment.id}`,
        failureUrl: `${baseUrl}/?topup=failed&payment_id=${payment.id}`,
      });
      if (!result.success) {
        await db.payment
          .update({ where: { id: payment.id }, data: { status: "failed" } })
          .catch(() => {});
        return NextResponse.json(
          { error: "فشل إنشاء عملية الدفع لدى Chargily", code: result.error },
          { status: 502 }
        );
      }
      await db.payment.update({
        where: { id: payment.id },
        data: {
          providerPaymentId: result.checkoutId,
          redirectUrl: result.checkoutUrl,
          requires3DSecure: true,
        },
      });
      return NextResponse.json({
        mode: "chargily_redirect",
        paymentId: payment.id,
        amount,
        checkoutUrl: result.checkoutUrl,
      });
    }

    // Chargily غير مهيّأ: محاكاة مصرّح بها في بيئة الاختبار فقط
    if (process.env.NODE_ENV === "production") {
      return NextResponse.json(
        { error: "بوابة Chargily غير مهيّأة — تعذّر بدء التعبئة بالبطاقة" },
        { status: 503 }
      );
    }
    const payment = await db.payment.create({
      data: {
        userId: user.id,
        amount,
        method: "card",
        status: "pending",
        escrowStatus: null,
        requires3DSecure: true,
      },
    });
    return NextResponse.json({
      mode: "sandbox_card",
      paymentId: payment.id,
      amount,
    });
  } catch (e) {
    console.error("wallet topup init error:", e);
    return NextResponse.json({ error: "تعذّر بدء عملية التعبئة" }, { status: 500 });
  }
}
