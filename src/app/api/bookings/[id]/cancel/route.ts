import { NextRequest } from "next/server";
import { cancelBooking } from "@/lib/booking-core";

/**
 * POST /api/bookings/[id]/cancel — إلغاء بسياسة الاسترداد (حرفي من القديم):
 * ≥48 ساعة = 100%، ≥24 = 50%، أقل = 0% + إعادة الوديعة كاملة (سكة المحفظة).
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  return cancelBooking(req, id);
}
