import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { getSessionUser } from "@/lib/session";
import { cancelBookingCore } from "@/lib/bookings/booking-core";

/**
 * POST /api/bookings/[id]/cancel — إلغاء بسياسة الاسترداد (حرفي من القديم):
 * ≥48 ساعة = 100%، ≥24 = 50%، أقل = 0% + إعادة الوديعة كاملة (سكة المحفظة).
 * الطبقة HTTP هنا: الجلسة (401) + استخراج السبب من الجسم + تغليف الناتج.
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

  const body = await req.json().catch(() => ({}));
  const cancelReason =
    typeof (body as Record<string, unknown>)?.reason === "string"
      ? ((body as Record<string, string>).reason ?? "").slice(0, 300)
      : "";

  try {
    const outcome = await cancelBookingCore(user.id, id, cancelReason);
    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }
    return NextResponse.json({
      booking: outcome.booking,
      refundAmount: outcome.refundAmount,
      refundPercent: outcome.refundPercent,
      depositReturned: outcome.depositReturned,
      escrowWasHeld: outcome.escrowWasHeld,
    });
  } catch (err) {
    logger.error("api/api/bookings/[id]/cancel", "cancelBooking route error:", { error: err instanceof Error ? err.message : String(err) });
    return NextResponse.json({ error: "تعذّر إتمام العملية — حاول لاحقاً" }, { status: 500 });
  }
}
