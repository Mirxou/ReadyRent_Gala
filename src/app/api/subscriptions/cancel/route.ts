import { NextRequest, NextResponse } from "next/server";
import { bestEffort, errorMessage, logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";

/**
 * POST /api/subscriptions/cancel — إلغاء الاشتراك النشط (منقول من القديم).
 * يقبل { planId } اختيارياً: عند حذفه يُلغى الاشتراك النشط الأحدث
 * (النموذج السيادي: اشتراك نشط واحد يظهر للواجهة).
 */
export async function POST(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    const body = await req.json().catch(() => null);
    const planId = typeof body?.planId === "string" ? body.planId : "";

    const subscription = await db.userSubscription.findFirst({
      where: {
        userId: user.id,
        status: "active",
        ...(planId ? { planId } : {}),
      },
      orderBy: { createdAt: "desc" },
      include: { plan: true },
    });

    if (!subscription) {
      return NextResponse.json(
        { error: "لا يوجد اشتراك نشط لهذه الخطة" },
        { status: 404 }
      );
    }

    // تعطيل الاشتراك (حرفي من القديم — بلا استرداد: الأجل مكتمل الخصم سلفاً)
    const updated = await db.userSubscription.update({
      where: { id: subscription.id },
      data: { status: "cancelled" },
    });

    await db.notification
      .create({
        data: {
          userId: user.id,
          type: "financial",
          title: "تم إلغاء الاشتراك",
          message: `تم إلغاء اشتراكك في خطة "${subscription.plan.nameAr || subscription.plan.planId}" بنجاح. يمكنك الاشتراك مجدداً في أي وقت.`,
        },
      })
      .catch(bestEffort("api/subscriptions", "best-effort cancellation notification failed"));

    return NextResponse.json({
      subscription: {
        id: updated.id,
        status: updated.status,
      },
    });
  } catch (e) {
    logger.error("api/subscriptions/cancel", "subscription cancel error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "حدث خطأ أثناء إلغاء الاشتراك — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
