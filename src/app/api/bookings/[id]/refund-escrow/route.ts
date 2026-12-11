import { NextRequest } from "next/server";
import { refundEscrowAdmin } from "@/lib/booking-core";

/**
 * POST /api/bookings/[id]/refund-escrow — استرداد إداري كامل
 * (admin/staff فقط — مادة 22): يُعيد الكراء + الوديعة إلى محفظة الزبون.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  return refundEscrowAdmin(req, id);
}
