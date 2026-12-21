import { NextRequest, NextResponse } from "next/server";
import { formatDZD } from "@/lib/payments/dzd";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { getSessionUser } from "@/lib/session";
import { WALLET_INSUFFICIENT, isWalletInsufficient } from "@/lib/bookings/sentinels";
import { isKycVerified, kycRequiredResponse } from "@/lib/kyc/kyc-gate";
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
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "سجّل الدخول لشراء التأمين" }, { status: 401 });
    }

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

      await tx.user.update({
        where: { id: user.id },
        data: { walletBalance: { decrement: plan.price } },
      });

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

      if (bookingId) {
        await tx.booking.update({
          where: { id: bookingId },
          data: { hasInsurance: true },
        });
      }

      await tx.transaction.create({
        data: {
          userId: user.id,
          type: "EXPENDITURE",
          amount: plan.price,
          referenceId: bookingId || payment.id,
          note: `شراء تأمين: ${planName}${bookingId ? ` — حجز ${bookingId}` : ""} (بوليصة مستقلة)`,
        },
      });

      const userName = fresh.firstName || "مستخدم";
      return { payment, walletBalance: fresh.walletBalance - plan.price, userName };
    });

    // سياسة الإشعارات المالية (AGENTS.md): best-effort خارج المعاملة.
    await db.notification
      .create({
        data: {
          userId: user.id,
          type: "financial",
          title: "تم شراء خطة التأمين بنجاح",
          message: `مرحباً ${result.userName}، تم خصم ${formatDZD(plan.price)} من محفظتك مقابل خطة التأمين "${planName}"${bookingId ? ` للحجز #${bookingId.slice(-6)}` : " كبوليصة مستقلة"}.`,
        },
      })
      .catch((e) =>
        logger.error("insurance notification failed for " + user.id, e instanceof Error ? e.message : String(e))
      );

    // قيد إيراد المنصة (دفتر الأرباح) — فشله لا يُفشل الشراء (حرفي من القديم)
    await db.platformRevenue
      .create({
        data: {
          source: "insurance",
          amount: plan.price,
          bookingId: bookingId || null,
          note: `تأمين ${planName}${bookingId ? ` — حجز ${bookingId.slice(-6)}` : " — بوليصة مستقلة"}`,
        },
      })
      .catch(() => null);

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
    logger.error("api/api/insurance/purchase", "insurance purchase error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "حدث خطأ أثناء شراء خطة التأمين — حاول مرة أخرى" },
      { status: 500 }
    );
  }
}
