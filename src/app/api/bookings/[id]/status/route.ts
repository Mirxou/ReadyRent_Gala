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

// SLPF-2: حماية عقد الأخطاء الموحّد — الرفع الخام من الدالة الأساسية
// (SQLite busy/timeout مثلاً) كان يهرب من مغلف {error} JSON الذي
// يلتزم به باقي الـ~94 مساراً. الآن أي استثناء غير مرسل يعود 500 JSON.
  try {
    return await transitionBookingStatus(req, id, newStatus);
  } catch (err) {
    console.error("transitionBookingStatus route error:", err);
    return NextResponse.json(
      { error: "تعذّر إتمام العملية — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
