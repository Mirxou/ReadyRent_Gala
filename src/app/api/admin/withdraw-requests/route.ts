import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/auth-gate";
import {
  WITHDRAW_METHOD_LABELS,
  WITHDRAW_STATUS_LABELS,
} from "@/lib/payouts";

/**
 * GET /api/admin/withdraw-requests — طابور تنفيذ سحب المحفظة (Phase E/E2)
 * عرض المحاسبة: الطلبات المعلقة أولها + إحصاءات الحالة + مبلغ الالتزام
 * المفتوح (الكل المخصوم غير المنفّذ). قراءة فقط.
 */
const PAGE_SIZE = 50;

export async function GET(req: NextRequest) {
  try {
    const gate = await requireRole(req, "admin");
    if (!gate.ok) return gate.response;

    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status");

    const [requests, counts, openAgg] = await Promise.all([
      db.withdrawRequest.findMany({
        where: status ? { status } : undefined,
        orderBy: { createdAt: "desc" },
        take: PAGE_SIZE,
        include: {
          user: { select: { id: true, email: true, firstName: true, lastName: true } },
        },
      }),
      db.withdrawRequest.groupBy({ by: ["status"], _count: { _all: true } }),
      db.withdrawRequest.aggregate({
        _sum: { amount: true },
        where: { status: { in: ["pending", "approved"] } },
      }),
    ]);

    return NextResponse.json({
      openCommitted: Number(openAgg._sum.amount ?? 0), // المبلغ المخصوم وغير المنفّذ بعد — Number(): درع Phase L (bigint على PG)
      counts: Object.fromEntries(
        counts.map((c) => [c.status, c._count._all])
      ),
      requests: requests.map((r) => ({
        id: r.id,
        userId: r.userId,
        userEmail: r.user.email,
        userName:
          [r.user.firstName, r.user.lastName].filter(Boolean).join(" ") ||
          r.user.email,
        amount: r.amount,
        method: r.method,
        methodLabelAr: WITHDRAW_METHOD_LABELS[r.method] ?? r.method,
        accountName: r.accountName,
        accountNumber: r.accountNumber,
        status: r.status,
        statusLabelAr: WITHDRAW_STATUS_LABELS[r.status] ?? r.status,
        adminNote: r.adminNote,
        transferRef: r.transferRef,
        withdrawDeadline: r.withdrawDeadline.toISOString(),
        processedBy: r.processedBy,
        processedAt: r.processedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (e) {
    logger.error("api/admin/withdraw-requests", "withdraw requests GET error:", {
      error: errorMessage(e),
    });
    return NextResponse.json(
      { error: "تعذّر تحميل طابور السحب — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
