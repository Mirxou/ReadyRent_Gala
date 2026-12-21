import { NextRequest } from "next/server";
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
    return Response.json({ error: "سجّل الدخول أولاً" }, { status: 401 });
  }
  if (!isStaff(user.role)) {
    return Response.json({ error: "هذا الإجراء للمشرفين فقط" }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const reason = String((body as Record<string, unknown>)?.reason ?? "customer_request").slice(0, 40);

  try {
    const outcome = await refundEscrowAdminCore(user.id, id, reason);
    if (!outcome.ok) {
      return Response.json({ error: outcome.error }, { status: outcome.status });
    }
    return Response.json({
      booking: outcome.booking,
      refundAmount: outcome.refundAmount,
    });
  } catch (err) {
    console.error("refundEscrowAdmin route error:", err);
    return Response.json({ error: "تعذّر إتمام العملية — حاول لاحقاً" }, { status: 500 });
  }
}
