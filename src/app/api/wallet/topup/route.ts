import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage, bestEffort } from "@/lib/logger";
import { formatDZD } from "@/lib/payments/dzd";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";
import { isChargilyConfigured, createChargilyCheckout } from "@/lib/payments/chargily";
import { isKycVerified, kycRequiredResponse } from "@/lib/kyc/kyc-gate";
import { checkWalletRateLimit } from "@/lib/rate-limiter";

const MIN_TOPUP = 500;
const MAX_TOPUP = 100_000; // سقف الدفعة الواحدة

/**
 * POST /api/wallet/topup — بدء تعبئة عبر البوابة الوحيدة: Chargily Pay.
 * ── مبدأ البوابة الواحدة: لا قضيب موازٍ إطلاقاً ──
 * الدفعة تُفتح pending ثم لا تُسوّى إلا عبر حدث البوابة الموقّع
 * (webhook HMAC). في بيئة الاختبار بلا مفتاح → جلسة محاكاة مصرّح بها
 * (confirm منفصل يمر بنفس مسار التسوية). في الإنتاج بلا مفتاح →
 * فشل صريح.
 */
export async function POST(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    const body = await req.json().catch(() => null);
    const amount = Number(body?.amount ?? 0);

    if (!Number.isInteger(amount) || amount < MIN_TOPUP || amount > MAX_TOPUP) {
      return NextResponse.json(
        { error: `المبلغ يجب أن يكون بين ${formatDZD(MIN_TOPUP)} و ${formatDZD(MAX_TOPUP)}` },
        { status: 400 }
      );
    }

    // حماية من استنزاف المحفظة — 20 عملية/دقيقة (نمط مشتريات المحفظة الموحد)
    const rateCheck = await checkWalletRateLimit(user.id);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: "طلبات كثيرة جداً — انتظر قليلاً ثم أعد المحاولة" },
        { status: 429 }
      );
    }

    // ── بوابة KYC (15-KYC-KYB): تعبئة المحفظة مسار دفع إلكتروني —
    // روح 18-05 + 05-01: لا حركة مالية بلا هوية موثّقة.
    if (!(await isKycVerified(user.id))) {
      return kycRequiredResponse();
    }

    // ─────────── البوابة الوحيدة: Chargily Pay ───────────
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
        description: `تعبئة محفظة STANDARD — ${amount} دج`,
        purpose: "wallet_topup",
        customerName: me
          ? `${me.firstName || ""} ${me.lastName || ""}`.trim() || undefined
          : undefined,
        customerEmail: me?.email ?? undefined,
        customerPhone: me?.phone ?? undefined,
        successUrl: `${baseUrl}/?topup=success&payment_id=${payment.id}`,
        failureUrl: `${baseUrl}/?topup=failed&payment_id=${payment.id}`,
      });
      if (!result.ok) {
        await db.payment
          .update({ where: { id: payment.id }, data: { status: "failed" } })
          .catch(bestEffort("payments", "payment failed-marker update failed"));
        return NextResponse.json(
          { error: "فشل إنشاء عملية الدفع لدى Chargily", code: result.code },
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

    // Chargily غير مهيّأ: محاكاة مصرّح بها في بيئة الاختبار فقط.
    // CI-TESTS (CI-FIX): الراية الصريحة PAYMENT_GATEWAY_SANDBOX=1 تسمح
    // بالمحاكاة حتى تحت runtime إنتاجي في CI — وبشرط ألا تكون البوابة
    // مُهيّأة أصلاً (فرع Chargily المُهيّأ أعلاه يستبقها). الإنتاج
    // الحقيقي بلا الراية يفشل صريحاً 503 كما كان تماماً.
    if (
      process.env.NODE_ENV === "production" &&
      process.env.PAYMENT_GATEWAY_SANDBOX !== "1"
    ) {
      return NextResponse.json(
        { error: "بوابة Chargily غير مهيّأة — تعذّر بدء التعبئة" },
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
    }, { status: 201 });
  } catch (e) {
    logger.error("api/wallet/topup", "wallet topup init error:", { error: errorMessage(e) });
    return NextResponse.json({ error: "تعذّر بدء عملية التعبئة" }, { status: 500 });
  }
}
