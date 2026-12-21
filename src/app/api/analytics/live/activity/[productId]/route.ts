import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";

// ═══════════════════════════════════════════════════════════════
// GET /api/analytics/live/activity/[productId] — نشاط مباشر لمنتج
// منقول من المانح بنفس المنطق (الحجوزات النشطة بديل الاهتمام
// الحي) مع تكييف موثّق: الرد camelCase مباشر بلا مغلف — نفس عرف
// مسارات analytics في هذا التطبيق — ويضيف مجموع النشاط الكلي
// (totalViews) لأن ProductHeartbeat يعرضه.
// عام بلا جلسة (عدّادات مجمّعة فقط، لا بيانات شخصية) — كما في
// المانح.
// ═══════════════════════════════════════════════════════════════

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ productId: string }> }
) {
  try {
    const { productId } = await params;
    if (!productId) {
      return NextResponse.json(
        { error: "معرّف المنتج مطلوب" },
        { status: 400 }
      );
    }

    // الاهتمام الحي = الحجوزات الجارية (pending/confirmed/active)
    const [activeBookings, totalBookings] = await Promise.all([
      db.booking.count({
        where: {
          productId,
          status: { in: ["pending", "confirmed", "active"] },
        },
      }),
      db.booking.count({ where: { productId } }),
    ]);

    return NextResponse.json({
      activeUsers: activeBookings,
      totalViews: totalBookings,
      isLive: activeBookings > 0,
    });
  } catch (e) {
    logger.error("api/api/analytics/live/activity/[productId]", "live activity error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "خطأ في جلب بيانات النشاط" },
      { status: 500 }
    );
  }
}
