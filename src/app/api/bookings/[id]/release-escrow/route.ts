import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { getSessionUser } from "@/lib/session";
import { releaseEscrowCore } from "@/lib/bookings/booking-core";

/**
 * POST /api/bookings/[id]/release-escrow — تأكيد الاستلام وتحرير الضمان
 * (مادة 17 من القانون 18-05): booking completed + عقد مُصاغ + عمولة
 * المنصة + دفعة صافية للبائع + إعادة الوديعة لمحفظة المستأجر.
 * الطبقة HTTP هنا: الجلسة (401) + تغليف الناتج الموحّد.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const user = await getSessionUser(req);
  if (!user) {
    return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
  }

  try {
    const outcome = await releaseEscrowCore(user.id, id);
    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }
    return NextResponse.json({
      booking: outcome.booking,
      platformFee: outcome.platformFee,
      vendorNetAmount: outcome.vendorNetAmount,
      commissionRate: outcome.commissionRate,
      depositReturned: outcome.depositReturned,
      payoutRecordId: outcome.payoutRecordId,
      contractFinalized: outcome.contractFinalized,
    });
  } catch (err) {
    logger.error("api/api/bookings/[id]/release-escrow", "releaseEscrow route error:", { error: err instanceof Error ? err.message : String(err) });
    return NextResponse.json({ error: "تعذّر إتمام العملية — حاول لاحقاً" }, { status: 500 });
  }
}
