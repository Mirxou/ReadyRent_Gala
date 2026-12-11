import { NextRequest } from "next/server";
import { releaseEscrow } from "@/lib/booking-core";

/**
 * POST /api/bookings/[id]/release-escrow — تأكيد الاستلام وتحرير الضمان
 * (مادة 17 من القانون 18-05): booking completed + عقد مُصاغ + عمولة
 * المنصة + دفعة صافية للبائع + إعادة الوديعة لمحفظة المستأجر.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  return releaseEscrow(req, id);
}
