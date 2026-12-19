import { NextRequest, NextResponse } from "next/server";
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

// SLPF-2: حماية عقد الأخطاء الموحّد — الرفع الخام من الدالة الأساسية
// (SQLite busy/timeout مثلاً) كان يهرب من مغلف {error} JSON الذي
// يلتزم به باقي الـ~94 مساراً. الآن أي استثناء غير مرسل يعود 500 JSON.
  try {
    return await cancelBooking(req, id);
  } catch (err) {
    console.error("cancelBooking route error:", err);
    return NextResponse.json(
      { error: "تعذّر إتمام العملية — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
