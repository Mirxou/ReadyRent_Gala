import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { parseJsonArray } from "@/lib/utils";

/** GET /api/plans — خطط الاشتراك + التأمين السيادي */
export async function GET(req: NextRequest) {
  try {
    // جلسة اختيارية (مسار عام) — خارج البوابة الإلزامية
    const user = await getSessionUser(req);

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
    logger.error("api/plans", "plans error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل الخطط — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
