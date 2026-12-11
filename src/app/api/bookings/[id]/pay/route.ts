import { NextRequest } from "next/server";
import { payBookingFromWallet } from "@/lib/booking-core";

/**
 * POST /api/bookings/[id]/pay — السداد من المحفظة (بديل جلسة Chargily
 * في بيئة الاختبار): pending/none → confirmed/held + دفعة + عقد مسودة.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  return payBookingFromWallet(req, id);
}
