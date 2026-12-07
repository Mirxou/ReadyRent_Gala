import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

/** GET /api/system — نبض النظام: صحة + سجل التدقيق + الإيرادات */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const withAudit = searchParams.get("audit") === "1";

    const [users, products, bookings, disputes, vouches, revenueRows, branches] =
      await Promise.all([
        db.user.count(),
        db.product.count(),
        db.booking.count(),
        db.dispute.count(),
        db.socialVouch.count(),
        db.platformRevenue.findMany({ orderBy: { createdAt: "desc" }, take: 12 }),
        db.branch.count(),
      ]);

    const totalRevenue = revenueRows.reduce((sum, r) => sum + r.amount, 0);
    const revenueBySource = {
      commission: revenueRows
        .filter((r) => r.source === "commission")
        .reduce((s, r) => s + r.amount, 0),
      subscription: revenueRows
        .filter((r) => r.source === "subscription")
        .reduce((s, r) => s + r.amount, 0),
      insurance: revenueRows
        .filter((r) => r.source === "insurance")
        .reduce((s, r) => s + r.amount, 0),
    };

    let audit: { id: string; action: string; target: string | null; createdAt: string }[] =
      [];
    if (withAudit) {
      const logs = await db.activityLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 15,
      });
      audit = logs.map((l) => ({
        id: l.id,
        action: l.action,
        target: l.target,
        createdAt: l.createdAt.toISOString(),
      }));
    }

    return NextResponse.json({
      stats: {
        users,
        products,
        bookings,
        disputes,
        vouches,
        branches,
        totalRevenue,
        revenueBySource,
        uptimeLabel: "نشط — الجزائر (UTC+1)",
      },
      revenue: revenueRows.map((r) => ({
        id: r.id,
        source: r.source,
        amount: r.amount,
        rate: r.rate,
        note: r.note,
        createdAt: r.createdAt.toISOString(),
      })),
      audit,
    });
  } catch (e) {
    console.error("system error:", e);
    return NextResponse.json(
      { error: "تعذّر جسّ نبض النظام — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
