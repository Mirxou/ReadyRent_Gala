import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import { db } from "@/lib/db";
import { optionalSession } from "@/lib/auth-gate";
import { parseJsonArray } from "@/lib/utils";

/** GET /api/plans — خطط الاشتراك + التأمين السيادي */
export async function GET(req: NextRequest) {
  try {
    // جلسة اختيارية عبر البوابة — انقطاع القاعدة 503 صادق (لا ضيف وهمي)
    const gate = await optionalSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    const [subscriptionPlans, insurancePlans, mySubscriptions] = await Promise.all([
      db.subscriptionPlan.findMany({
        where: { isActive: true },
        orderBy: { price: "asc" },
      }),
      db.insurancePlan.findMany({
        where: { isActive: true },
        orderBy: { price: "asc" },
      }),
      user
        ? db.userSubscription.findMany({
            where: { userId: user.id, status: "active" },
            include: { plan: true },
          })
        : Promise.resolve([]),
    ]);

    return NextResponse.json({
      subscriptions: subscriptionPlans.map((p) => ({
        id: p.id,
        planId: p.planId,
        nameAr: p.nameAr,
        price: p.price,
        bookingsLimit: p.bookingsLimit,
        features: parseJsonArray<string>(p.features),
      })),
      insurance: insurancePlans.map((p) => ({
        id: p.id,
        nameAr: p.nameAr,
        price: p.price,
        coverageAr: p.coverageAr,
      })),
      myPlans: mySubscriptions.map((s) => ({
        id: s.id,
        planNameAr: s.plan.nameAr,
        status: s.status,
        endDate: s.endDate ? s.endDate.toISOString() : null,
      })),
    });
  } catch (e) {
    logger.error("api/plans", "plans error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل الخطط — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
