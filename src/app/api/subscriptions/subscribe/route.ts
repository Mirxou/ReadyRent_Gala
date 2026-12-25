import { NextRequest, NextResponse } from "next/server";
import { bestEffort, errorMessage, logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";
import { WALLET_INSUFFICIENT, isWalletInsufficient } from "@/lib/bookings/sentinels";
import { checkWalletRateLimit } from "@/lib/rate-limiter";

/**
 * POST /api/subscriptions/subscribe — الاشتراك في خطة (منقول من القديم).
 * منطق القديم حرفياً: الخطة موجودة ومفعّلة، لا اشتراك نشط مثيل لها،
 * رصيد كافٍ → خصم ذرّي من المحفظة + سجل EXPENDITURE + اشتراك نشط
 * لمدة 30 يوماً + قيد إيراد المنصة (source subscription) + إشعار.
 */
export async function POST(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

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
    if (!planId) {
      return NextResponse.json(
        { error: "يرجى تحديد خطة الاشتراك" },
        { status: 400 }
      );
    }

    const plan = await db.subscriptionPlan.findUnique({ where: { id: planId } });
    if (!plan) {
      return NextResponse.json(
        { error: "خطة الاشتراك غير موجودة" },
        { status: 404 }
      );
    }
    if (!plan.isActive) {
      return NextResponse.json(
        { error: "هذه الخطة غير متاحة حالياً" },
        { status: 400 }
      );
    }

    // لا اشتراك نشط مثيل لنفس الخطة (حرفي من القديم)
    const existingSub = await db.userSubscription.findFirst({
      where: { userId: user.id, planId, status: "active" },
    });
    if (existingSub) {
      return NextResponse.json(
        { error: "لديك اشتراك نشط بالفعل في هذه الخطة" },
        { status: 409 }
      );
    }

    const now = new Date();
    const endDate = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000); // +30 يوماً
    const planName = plan.nameAr || plan.nameEn || planId;

    // خصم ذرّي: التحقق من الرصيد داخل المعاملة نفسها (حرفي من القديم)
    const result = await db.$transaction(async (tx) => {
      const fresh = await tx.user.findUnique({
        where: { id: user.id },
        select: { walletBalance: true },
      });
      if (!fresh || fresh.walletBalance < plan.price) {
        throw new Error(WALLET_INSUFFICIENT);
      }

      await tx.user.update({
        where: { id: user.id },
        data: { walletBalance: { decrement: plan.price } },
      });

      const subscription = await tx.userSubscription.create({
        data: {
          userId: user.id,
          planId,
          amount: plan.price,
          status: "active",
          startDate: now,
          endDate,
        },
      });

      await tx.transaction.create({
        data: {
          userId: user.id,
          type: "EXPENDITURE",
          amount: plan.price,
          referenceId: subscription.id,
          note: `اشتراك في خطة ${planName}`,
        },
      });

      return { subscription, walletBalance: fresh.walletBalance - plan.price };
    });

    // قيد إيراد المنصة (دفتر الأرباح) — فشله لا يُفشل الاشتراك (حرفي من القديم)
    await db.platformRevenue
      .create({
        data: {
          source: "subscription",
          amount: plan.price,
          note: `اشتراك ${planName} — مستخدم ${user.id.slice(-6)}`,
        },
      })
      .catch(bestEffort("api/subscriptions", "best-effort revenue ledger failed"));

    await db.notification
      .create({
        data: {
          userId: user.id,
          type: "financial",
          title: "تم الاشتراك بنجاح",
          message: `تم الاشتراك في خطة "${planName}" بنجاح. اشتراكك صالح لمدة 30 يوماً.`,
        },
      })
      .catch(bestEffort("api/subscriptions", "best-effort revenue ledger failed"));

    return NextResponse.json(
      {
        subscription: {
          id: result.subscription.id,
          planNameAr: planName,
          amount: plan.price,
          endDate: endDate.toISOString(),
        },
        walletBalance: result.walletBalance,
      },
      { status: 201 }
    );
  } catch (e) {
    if (e instanceof Error && isWalletInsufficient(e)) {
      return NextResponse.json(
        { error: "رصيد المحفظة غير كافٍ للاشتراك في هذه الخطة" },
        { status: 402 }
      );
    }
    logger.error("api/subscriptions/subscribe", "subscription subscribe error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "حدث خطأ أثناء الاشتراك في الخطة — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
