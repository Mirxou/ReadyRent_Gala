import { NextRequest, NextResponse } from "next/server";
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

// SLPF-2: حماية عقد الأخطاء الموحّد — الرفع الخام من الدالة الأساسية
// (SQLite busy/timeout مثلاً) كان يهرب من مغلف {error} JSON الذي
// يلتزم به باقي الـ~94 مساراً. الآن أي استثناء غير مرسل يعود 500 JSON.
  try {
    return await releaseEscrow(req, id);
  } catch (err) {
    console.error("releaseEscrow route error:", err);
    return NextResponse.json(
      { error: "تعذّر إتمام العملية — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
