import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { resolveDisputeViewerRole } from "@/lib/bookings/booking-access";

// ═══════════════════════════════════════════════════════════════
// GET /api/disputes/[id]/history — الخط الزمني للنزاع
// منقول من donor مع توسيع موثّق: التفويض هنا «لأطراف النزاع»
// (صاحب النزاع / بائع المنتج / إدارة) عبر resolveBookingAccess — القديم
// قصره على الصاحب والإدارة، والبائع طرف أصيل في ملف العدالة.
// الخط الزمني: مدخل إنشاء الملف + كل الرسائل (تصاعدياً) مع علامة
// isStatusChange لرسائل النظام التي تبدأ بـ «تم تغيير حالة النزاع»
// (آلية القديم نفسها لتمثيل تغيّرات الحالة).
// ═══════════════════════════════════════════════════════════════

/** GET — طرف النزاع فقط. */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "يلزم تسجيل الدخول" }, { status: 401 });
    }
    const { id } = await params;

    const dispute = await db.dispute.findUnique({
      where: { id },
      include: { booking: true },
    });
    if (!dispute) {
      return NextResponse.json({ error: "النزاع غير موجود" }, { status: 404 });
    }

    // التفويض: صاحب النزاع / بائع منتج الحجز / إدارة — عبر resolveDisputeViewerRole
    const myRole = await resolveDisputeViewerRole(user.id, user.role, dispute);
    if (myRole === "none") {
      return NextResponse.json(
        { error: "غير مصرّح بالوصول إلى سجل هذا النزاع" },
        { status: 403 }
      );
    }

    const messages = await db.disputeMessage.findMany({
      where: { disputeId: id },
      orderBy: { createdAt: "asc" },
    });

    // الخط الزمني: إنشاء الملف (filed عند الإنشاء في هذه المنصة) ثم الرسائل
    const timeline = [
      {
        id: "dispute_created",
        type: "system",
        message: 'تم إنشاء النزاع بحالة "filed"',
        senderId: null as string | null,
        createdAt: dispute.createdAt.toISOString(),
        isStatusChange: true,
        status: "filed",
      },
      ...messages.map((m) => ({
        id: m.id,
        type: m.type,
        message: m.message,
        senderId: m.senderId,
        createdAt: m.createdAt.toISOString(),
        isStatusChange:
          m.type === "system" && m.message.startsWith("تم تغيير حالة النزاع"),
      })),
    ];

    return NextResponse.json({
      dispute: { id, status: dispute.status },
      timeline,
    });
  } catch (e) {
    logger.error("api/api/disputes/[id]/history", "dispute history error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل سجل النزاع — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
