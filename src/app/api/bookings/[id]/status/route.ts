import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { transitionBookingStatusCore } from "@/lib/bookings/booking-core";

/**
 * PATCH /api/bookings/[id]/status — آلة حالات الحجز (حرفي من القديم):
 * pending→confirmed، confirmed→active، active→completed.
 * الإلغاء له مسار مخصّص (سياسة الاسترداد).
 * الطبقة HTTP هنا: الجلسة (401) + تغليف الناتج الموحّد.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const body = await req.json().catch(() => null);
  const newStatus = typeof body?.status === "string" ? body.status : "";
  if (!newStatus) {
    return NextResponse.json({ error: "حقل status مطلوب" }, { status: 400 });
  }

  const user = await getSessionUser(req);
  if (!user) {
    return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
  }

  try {
    const outcome = await transitionBookingStatusCore(user.id, id, newStatus);
    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }
    return NextResponse.json({
      booking: outcome.booking,
      previousStatus: outcome.previousStatus,
      newStatus: outcome.newStatus,
    });
  } catch (err) {
    console.error("transitionBookingStatus route error:", err);
    return NextResponse.json({ error: "تعذّر إتمام العملية — حاول لاحقاً" }, { status: 500 });
  }
}
