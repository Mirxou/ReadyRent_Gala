import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { getSessionUser } from "@/lib/session";
import { renewBookingCycle } from "@/lib/bookings/booking-core";

/**
 * POST /api/bookings/[id]/renew — تجديد دورة الكراء المتكرر (درس PayRent:
 * التحصيل الدوري المتكرر منتج بحد ذاته).
 * الجسم: { chargeNow?: boolean } — إن true والمستأجر صاحب الحجز هو الطالب
 * → سداد فوري من المحفظة (نفس نواة السداد)؛ وإلا تُنشأ الدورة pending
 * ويسددها المستأجر عبر مسار /pay.
 * التفويض: صاحب الحجز أو بائع المنتج أو admin (resolveBookingAccess) —
 * السداد الفوري حصراً لصاحب الحجز (المحفظة محفظته).
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json(
        { error: "سجّل الدخول لتجديد الكراء المتكرر" },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => null);
    const chargeNow = body?.chargeNow === true;

    const outcome = await renewBookingCycle(user.id, id, { chargeNow });
    if (!outcome.ok) {
      return NextResponse.json(
        { error: outcome.error, code: outcome.code ?? undefined },
        { status: outcome.status }
      );
    }

    return NextResponse.json({
      renewal: outcome.renewal,
      payment: outcome.payment,
      needsPayment: outcome.needsPayment,
    });
  } catch (e) {
    logger.error("api/api/bookings/[id]/renew", "booking renew POST error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تجديد الدورة — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
