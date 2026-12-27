import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";
import { WITHDRAW_STATUS_LABELS } from "@/lib/payouts";

const TYPE_LABELS: Record<string, string> = {
  INCOME: "إيداع دخل",
  EXPENDITURE: "مصروف",
  ESCROW_HELD: "ضمان محتجز",
  ESCROW_RELEASED: "ضمان مُفرج",
  ESCROW_REFUNDED: "استرداد ضمان",
  DEPOSIT: "إيداع محفظة",
  WITHDRAWAL: "سحب أموال",
  TRANSFER: "تحويل",
};

export async function GET(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    const [freshUser, transactions, escrowAgg, bookingCount, withdrawRequests] =
      await Promise.all([
        db.user.findUnique({
          where: { id: user.id },
          select: { walletBalance: true, trustScore: true },
        }),
        db.transaction.findMany({
          where: { userId: user.id },
          orderBy: { createdAt: "desc" },
          take: 30,
        }),
        // VICTORY-V2: مجموع ضمان جارٍ (لا تراكم تاريخي) — يطابق
        // دلالة activeEscrowCount: المبلغ المحتجز فعلاً الآن = مجموع
        // حجوزات escrowStatus="held". الجمع التاريخي لقيود ESCROW_HELD
        // بلا خصم المُفرج كان يضخّم الرقم للأبد (661,170 بدل 265,160).
        db.booking.aggregate({
          where: { userId: user.id, escrowStatus: "held" },
          _sum: { totalPrice: true },
        }),
        db.booking.count({
          where: { userId: user.id, escrowStatus: "held" },
        }),
        // E2 (Phase E): طلبات سحبي — حالة التنفيذ قابلة للتتبّع من الواجهة
        db.withdrawRequest.findMany({
          where: { userId: user.id },
          orderBy: { createdAt: "desc" },
          take: 15,
        }),
      ]);

    return NextResponse.json({
      walletBalance: freshUser?.walletBalance ?? user.walletBalance,
      trustScore: freshUser?.trustScore ?? user.trustScore,
      escrowHeld: escrowAgg._sum.totalPrice ?? 0,
      activeEscrowCount: bookingCount,
      transactions: transactions.map((t) => ({
        id: t.id,
        type: t.type,
        typeLabel: TYPE_LABELS[t.type] ?? t.type,
        amount: t.amount,
        note: t.note,
        referenceId: t.referenceId,
        createdAt: t.createdAt,
      })),
      withdrawRequests: withdrawRequests.map((r) => ({
        id: r.id,
        amount: r.amount,
        method: r.method,
        status: r.status,
        statusLabelAr: WITHDRAW_STATUS_LABELS[r.status] ?? r.status,
        adminNote: r.adminNote,
        transferRef: r.transferRef,
        withdrawDeadline: r.withdrawDeadline.toISOString(),
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (e) {
    logger.error("api/wallet", "wallet error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل المحفظة" },
      { status: 500 }
    );
  }
}
