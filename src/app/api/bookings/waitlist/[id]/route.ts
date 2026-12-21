import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";

/** DELETE /api/bookings/waitlist/[id] — مغادرة قائمة الانتظار. */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;
    const { id } = await params;
    const item = await db.waitlistItem.findFirst({
      where: { id, userId: user.id },
    });
    if (!item) {
      return NextResponse.json({ error: "العنصر غير موجود" }, { status: 404 });
    }
    await db.waitlistItem.delete({ where: { id: item.id } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    logger.error("api/bookings/waitlist/[id]", "waitlist DELETE error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ error: "تعذّر حذف العنصر" }, { status: 500 });
  }
}
