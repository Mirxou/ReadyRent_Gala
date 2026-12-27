import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";

export async function GET(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    // الوضع الخفيف (نبض الشارة S5): ?count=1 يعيد العدّاد فقط بلا قائمة —
    // إضافي لا يغير عقد الاستجابة الافتراضية إطلاقاً.
    if (req.nextUrl.searchParams.get("count") === "1") {
      const unread = await db.notification.count({
        where: { userId: user.id, isRead: false },
      });
      return NextResponse.json({ unread });
    }

    const notifications = await db.notification.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 25,
    });

    return NextResponse.json({
      unread: notifications.filter((n) => !n.isRead).length,
      notifications: notifications.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        message: n.message,
        isRead: n.isRead,
        createdAt: n.createdAt,
      })),
    });
  } catch (e) {
    logger.error("api/notifications", "notifications GET error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل الإشعارات" },
      { status: 500 }
    );
  }
}

/** Mark all notifications as read. */
export async function POST(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    await db.notification.updateMany({
      where: { userId: user.id, isRead: false },
      data: { isRead: true },
    });

    return NextResponse.json({ ok: true });
  } catch (e) {
    logger.error("api/notifications", "notifications POST error:", { error: errorMessage(e) });
    return NextResponse.json({ error: "تعذّر تحديث الإشعارات" }, { status: 500 });
  }
}
