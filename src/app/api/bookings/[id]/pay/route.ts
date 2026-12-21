import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { getSessionUser } from "@/lib/session";
import { chargeBookingFromWallet } from "@/lib/bookings/booking-core";

/**
 * POST /api/bookings/[id]/pay — السداد من المحفظة (بديل جلسة Chargily
 * في بيئة الاختبار): pending/none → confirmed/held + دفعة + عقد مسودة.
 * الطبقة HTTP هنا: استخراج الجلسة (401) وتغليف ناتج النواة الموحّد.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const user = await getSessionUser(req);
  if (!user) {
    return NextResponse.json({ error: "سجّل الدخول لإتمام السداد" }, { status: 401 });
  }

  try {
    const outcome = await chargeBookingFromWallet(user.id, id);
    if (!outcome.ok) {
      return NextResponse.json(
        { error: outcome.error, code: outcome.code ?? undefined, charge: outcome.charge },
        { status: outcome.status }
      );
    }
    // 201 — عملية السداد تُنشئ سجلاً مالياً (Payment + مسودة عقد)
    return NextResponse.json(
      {
      booking: outcome.booking,
      charge: outcome.charge,
      rent: outcome.rent,
      deposit: outcome.deposit,
      renterFeeShare: outcome.renterFeeShare,
      serviceFee: outcome.serviceFee,
      feePayer: outcome.feePayer,
      walletBalance: outcome.walletBalance,
      contractId: outcome.contractId,
      },
      { status: 201 }
    );
  } catch (err) {
    logger.error("api/api/bookings/[id]/pay", "pay route error:", { error: err instanceof Error ? err.message : String(err) });
    return NextResponse.json({ error: "تعذّر إتمام العملية — حاول لاحقاً" }, { status: 500 });
  }
}
