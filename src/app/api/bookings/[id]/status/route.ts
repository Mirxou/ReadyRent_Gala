import { NextRequest, NextResponse } from "next/server";
import { transitionBookingStatus } from "@/lib/booking-core";

/**
 * PATCH /api/bookings/[id]/status — آلة حالات الحجز (حرفي من القديم):
 * pending→confirmed، confirmed→active، active→completed.
 * الإلغاء له مسار مخصّص (سياسة الاسترداد).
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
  return transitionBookingStatus(req, id, newStatus);
}
