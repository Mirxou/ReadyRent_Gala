import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";

/**
 * PATCH /api/bookings/cart/items/[id] — تحديث التواريخ/الكمية/الخيارات.
 * DELETE /api/bookings/cart/items/[id] — حذف عنصر من السلة.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    const { id } = await params;

    const item = await db.cartItem.findFirst({
      where: { id, userId: user.id },
    });
    if (!item) {
      return NextResponse.json(
        { error: "العنصر غير موجود في سلتك" },
        { status: 404 }
      );
    }

    const body = await req.json().catch(() => null);
    const data: Record<string, string | number | null> = {};

    if (typeof body?.startDate === "string" && body.startDate) {
      data.startDate = body.startDate;
    }
    if (typeof body?.endDate === "string" && body.endDate) {
      data.endDate = body.endDate;
    }
    if (Number.isInteger(body?.quantity) && body.quantity > 0) {
      data.quantity = body.quantity;
    }
    if (typeof body?.size === "string") {
      data.size = body.size || null;
    }
    if (typeof body?.color === "string") {
      data.color = body.color || null;
    }

    const sDate = (data.startDate as string) ?? item.startDate;
    const eDate = (data.endDate as string) ?? item.endDate;
    if (sDate && eDate) {
      const start = new Date(`${sDate}T00:00:00`);
      const end = new Date(`${eDate}T00:00:00`);
      if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) {
        return NextResponse.json(
          { error: "تواريخ غير صالحة — النهاية يجب أن تكون بعد البداية" },
          { status: 400 }
        );
      }
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ updated: false, item: { id: item.id } });
    }

    const updated = await db.cartItem.update({
      where: { id: item.id },
      data,
    });

    return NextResponse.json({
      updated: true,
      item: {
        id: updated.id,
        startDate: updated.startDate,
        endDate: updated.endDate,
        quantity: updated.quantity,
        size: updated.size,
        color: updated.color,
      },
    });
  } catch (e) {
    logger.error("api/api/bookings/cart/items/[id]", "cart item PATCH error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تحديث العنصر — حاول لاحقاً" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    const { id } = await params;

    const item = await db.cartItem.findFirst({
      where: { id, userId: user.id },
    });
    if (!item) {
      return NextResponse.json(
        { error: "العنصر غير موجود في سلتك" },
        { status: 404 }
      );
    }

    await db.cartItem.delete({ where: { id: item.id } });
    return NextResponse.json({ removed: true });
  } catch (e) {
    logger.error("api/api/bookings/cart/items/[id]", "cart item DELETE error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر حذف العنصر — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
