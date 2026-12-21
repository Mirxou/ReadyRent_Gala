import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { isStaff } from "@/lib/roles";

/**
 * GET /api/admin/payout-requests — طابور معالجة السحب (منقول من النسخة
 * القديمة). الدخول محصور بـ admin/staff — هذا الطابور هو الرِجل البشرية
 * في مسار النقود 360°. كل طلبات السحب الأحدث أولاً بسقف 100 مع اسم
 * البائع/المعرّف والمبلغ والطريقة والوجهة والحالة، ومجاميع المعلّق.
 */
const PAYOUT_METHOD_LABELS: Record<string, string> = {
  // مفاتيح خريطة المانح (lib/payouts.ts)
  ccp: "حساب بريدي (CCP)",
  baridimob: "باريدي موب (RIP)",
  rib: "حساب بنكي (RIB)",
  // مفاتيح توثيق المخطط (تعليقات PayoutRequest.method)
  ccp_transfer: "حوالة بريدية (CCP)",
  bank_transfer: "حوالة بنكية",
  chargily_payout: "شارجيلي",
};

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    if (!isStaff(user.role)) {
      return NextResponse.json(
        { error: "هذه الواجهة مخصّصة للإدارة" },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const status = (searchParams.get("status") ?? "").trim();
    const where: { status?: string } = {};
    if (status) where.status = status;

    const [requests, pendingAgg] = await Promise.all([
      db.payoutRequest.findMany({
        where,
        include: {
          vendor: { select: { id: true, name: true, nameAr: true } },
          user: { select: { id: true, email: true, firstName: true, lastName: true, username: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      db.payoutRequest.aggregate({
        _count: { _all: true },
        _sum: { amount: true },
        where: { status: "pending" },
      }),
    ]);

    return NextResponse.json({
      requests: requests.map((r) => ({
        id: r.id,
        amount: r.amount,
        method: r.method,
        methodLabel: r.method
          ? (PAYOUT_METHOD_LABELS[r.method] ?? r.method)
          : "—",
        accountName: r.accountName,
        accountNumber: r.accountNumber,
        status: r.status,
        adminNote: r.adminNote,
        transferRef: r.transferRef,
        processedAt: r.processedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
        vendor: r.vendor
          ? { id: r.vendor.id, name: r.vendor.name, nameAr: r.vendor.nameAr }
          : null,
        requester:
          r.user?.username ||
          [r.user?.firstName, r.user?.lastName].filter(Boolean).join(" ") ||
          r.user?.email ||
          "—",
      })),
      pendingCount: pendingAgg._count._all,
      pendingAmount: pendingAgg._sum.amount ?? 0,
    });
  } catch (e) {
    logger.error("api/api/admin/payout-requests", "admin payout-requests GET error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر جلب طلبات السحب" },
      { status: 500 }
    );
  }
}
