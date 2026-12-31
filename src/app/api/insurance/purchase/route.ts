import { NextRequest, NextResponse } from "next/server";
import { formatDZD } from "@/lib/dzd";
import { db } from "@/lib/db";
import { errorMessage, logger } from "@/lib/logger";
import { requireSession } from "@/lib/auth-gate";
import { WALLET_INSUFFICIENT, INSURANCE_ALREADY, isWalletInsufficient } from "@/lib/bookings/sentinels";
import { postMoneyEvent } from "@/lib/money/post-money-event";
import { isKycVerified, kycRequiredResponse } from "@/lib/kyc/gate";
import { checkWalletRateLimit } from "@/lib/rate-limiter";

/**
 * POST /api/insurance/purchase — شراء خطة تأمين من المحفظة (منقول من القديم).
 * الجسم: { planId, bookingId? } — عند تقديم bookingId يُتحقق من ملكية الحجز
 * ويُوسم hasInsurance=true (حرفي من القديم)، وبدونه يكون شراءً مستقلاً.
 * المسار الذرّي: خصم + سجل EXPENDITURE + Payment مكتملة (wallet) +
 * قيد إيراد المنصة (source insurance) + إشعار.
 */
export async function POST(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    // ── بوابة KYC (15-KYC-KYB): صرف المحفظة مسار مالي/تعاقدي —
    // لا حركة مال بلا هوية موثّقة (روح 18-05 + 05-01، مواءمة topup/booking-create).
    if (!(await isKycVerified(user.id))) {
      return kycRequiredResponse();
    }

    // حماية من استنزاف المحفظة — 20 عملية/دقيقة (حرفي من القديم)
    const rateCheck = await checkWalletRateLimit(user.id);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: "طلبات كثيرة جداً — انتظر قليلاً ثم أعد المحاولة" },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => null);
    const planId = typeof body?.planId === "string" ? body.planId : "";
    const bookingId = typeof body?.bookingId === "string" ? body.bookingId : "";

    if (!planId) {
      return NextResponse.json(
        { error: "معرف خطة التأمين مطلوب" },
        { status: 400 }
      );
    }

    const plan = await db.insurancePlan.findUnique({ where: { id: planId } });
    if (!plan) {
      return NextResponse.json(
        { error: "خطة التأمين غير موجودة" },
        { status: 404 }
      );
    }
    if (!plan.isActive) {
      return NextResponse.json(
        { error: "خطة التأمين غير مفعلة حالياً" },
        { status: 400 }
      );
    }

    // عند ربط التأمين بحجز: تحقق الملكية + عدم التأمين المسبق (حرفي من القديم)
    if (bookingId) {
      const booking = await db.booking.findUnique({
        where: { id: bookingId },
        select: { id: true, userId: true, hasInsurance: true },
      });
      if (!booking) {
        return NextResponse.json(
          { error: "الحجز غير موجود" },
          { status: 404 }
        );
      }
      if (booking.userId !== user.id) {
        return NextResponse.json(
          { error: "غير مصرح بإضافة تأمين لهذا الحجز" },
          { status: 403 }
        );
      }
      if (booking.hasInsurance) {
        return NextResponse.json(
          { error: "هذا الحجز مؤمن بالفعل" },
          { status: 409 }
        );
      }
    }

    const planName = plan.nameAr || plan.nameEn || "خطة تأمين";

    // خصم ذرّي + دفعة + وسم الحجز + إشعار — كلها أو لا شيء (نمط المحفظة الموحّد)
    const result = await db.$transaction(async (tx) => {
      const fresh = await tx.user.findUnique({
        where: { id: user.id },
        select: { walletBalance: true, firstName: true },
      });
      if (!fresh || fresh.walletBalance < plan.price) {
        throw new Error(WALLET_INSUFFICIENT);
      }

      // استحواذ CAS قبل أي خصم: وسم الحجز شرطياً بhasInsurance:false —
      // الطلب المتزامن الثاني يفشل هنا (count=0) قبل لمس المحفظة، فلا
      // خصم مزدوج لذات الحجز (المسبق أعلاه للرسالة الودية 409 فقط).
      // H3 (Phase H): الخطة نفسها تُربط بالحجز داخل نفس الاستحواذ —
      // سقف التغطية يصبح قابلاً للإثبات عند تقديم المطالبة لاحقاً.
      if (bookingId) {
        const claimed = await tx.booking.updateMany({
          where: { id: bookingId, hasInsurance: false },
          data: { hasInsurance: true, insurancePlanId: plan.id },
        });
        if (claimed.count === 0) throw new Error(INSURANCE_ALREADY);
      }

      // سجل الدفعة — مكتملة فوراً عبر المحفظة (لا ضمان على بوليصة التأمين)
      const payment = await tx.payment.create({
        data: {
          userId: user.id,
          bookingId: bookingId || null,
          amount: plan.price,
          method: "wallet",
          status: "completed",
          escrowStatus: null,
          requires3DSecure: false,
        },
      });

      // B1: الخصم + سجل EXPENDITURE + قيد إيراد المنصة (درس A3) — قيد واحد
      // عبر سدّ المال الموحّد؛ فشل أي خطوة يتراجع بالخصم كاملاً
      // (لا إيراد ضائع ولا خصم بلا دفتر). النوتات والمراجع حرفية من القديم.
      const { walletBalance: newBalance } = await postMoneyEvent(tx, {
        userId: user.id,
        direction: "debit",
        amount: Number(plan.price), // Number(): درع Phase L
        transactionType: "EXPENDITURE",
        referenceId: bookingId || payment.id,
        note: `شراء تأمين: ${planName}${bookingId ? ` — حجز ${bookingId}` : ""} (بوليصة مستقلة)`,
        platformRevenue: {
          source: "insurance",
          amount: Number(plan.price), // Number(): درع Phase L
          bookingId: bookingId || null,
          note: `تأمين ${planName}${bookingId ? ` — حجز ${bookingId.slice(-6)}` : " — بوليصة مستقلة"}`,
        },
      });

      const userName = fresh.firstName || "مستخدم";
      return { payment, walletBalance: newBalance, userName };
    });

    // سياسة الإشعارات المالية (AGENTS.md): best-effort خارج المعاملة.
    await db.notification
      .create({
        data: {
          userId: user.id,
          type: "financial",
          title: "تم شراء خطة التأمين بنجاح",
          message: `مرحباً ${result.userName}، تم خصم ${formatDZD(Number(plan.price))} من محفظتك مقابل خطة التأمين "${planName}"${bookingId ? ` للحجز #${bookingId.slice(-6)}` : " كبوليصة مستقلة"}.`,
        },
      })
      .catch((e) =>
        logger.error("api/insurance notification failed for " + user.id, errorMessage(e))
      );

    return NextResponse.json(
      {
        insurance: {
          planId: plan.id,
          planNameAr: plan.nameAr,
          bookingId: bookingId || null,
          amountPaid: plan.price,
          paymentId: result.payment.id,
        },
        walletBalance: result.walletBalance,
      },
      { status: 201 }
    );
  } catch (e) {
    if (e instanceof Error && isWalletInsufficient(e)) {
      return NextResponse.json(
        { error: "رصيد المحفظة غير كافٍ لشراء خطة التأمين" },
        { status: 402 }
      );
    }
    // سباق الشراء المتزامن: الاستحواذ فشل — نفس رسالة الحارس الودية 409
    if (e instanceof Error && e.message === INSURANCE_ALREADY) {
      return NextResponse.json(
        { error: "هذا الحجز مؤمن بالفعل" },
        { status: 409 }
      );
    }
    logger.error("api/insurance/purchase", "insurance purchase error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "حدث خطأ أثناء شراء خطة التأمين — حاول مرة أخرى" },
      { status: 500 }
    );
  }
}
