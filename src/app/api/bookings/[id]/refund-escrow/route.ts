import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { requireRole } from "@/lib/auth-gate";
import { STAFF_ROLES } from "@/lib/roles";
import { refundEscrowAdminCore } from "@/lib/bookings/booking-core";

/**
 * POST /api/bookings/[id]/refund-escrow — استرداد إداري كامل
 * (admin/staff فقط — مادة 22): يُعيد الكراء + الوديعة إلى محفظة الزبون.
 * الطبقة HTTP هنا: VICTORY-V2 (لا جلسة = 401، جلسة بلا إشراف = 403)
 * + استخراج السبب من الجسم + تغليف الناتج.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const gate = await requireRole(req, ...STAFF_ROLES);
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const body = await req.json().catch(() => ({}));
  const reason = String((body as Record<string, unknown>)?.reason ?? "customer_request").slice(0, 40);

  try {
    const outcome = await refundEscrowAdminCore(user.id, id, reason);
    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }
    return NextResponse.json({
      booking: outcome.booking,
      refundAmount: outcome.refundAmount,
    });
  } catch (err) {
    logger.error("api/bookings/[id]/refund-escrow", "refundEscrowAdmin route error:", { error: err instanceof Error ? err.message : String(err) });
    return NextResponse.json({ error: "تعذّر إتمام العملية — حاول لاحقاً" }, { status: 500 });
  }
}
