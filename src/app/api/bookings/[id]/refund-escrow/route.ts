import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { getSessionUser } from "@/lib/session";
import { isStaff } from "@/lib/roles";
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
  const user = await getSessionUser(req);
  if (!user) {
    return NextResponse.json({ error: "سجّل الدخول أولاً" }, { status: 401 });
  }
  if (!isStaff(user.role)) {
    return NextResponse.json({ error: "هذا الإجراء للمشرفين فقط" }, { status: 403 });
  }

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
    logger.error("api/api/bookings/[id]/refund-escrow", "refundEscrowAdmin route error:", { error: err instanceof Error ? err.message : String(err) });
    return NextResponse.json({ error: "تعذّر إتمام العملية — حاول لاحقاً" }, { status: 500 });
  }
}
