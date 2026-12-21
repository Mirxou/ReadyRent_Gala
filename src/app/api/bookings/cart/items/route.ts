import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";

/**
 * POST /api/bookings/cart/items — إضافة عنصر للسلة (من القديم):
 * سعر خادمي (تجاهل سعر العميل)، منع التكرار، تحقق التوفر والتواريخ.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json(
        { error: "سجّل الدخول أولاً لإضافة عنصر للسلة" },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => null);
    const productId = typeof body?.productId === "string" ? body.productId : "";
    const startDate =
      typeof body?.startDate === "string" && body.startDate ? body.startDate : null;
    const endDate =
      typeof body?.endDate === "string" && body.endDate ? body.endDate : null;
    const size = typeof body?.size === "string" && body.size ? body.size : null;
    const color = typeof body?.color === "string" && body.color ? body.color : null;
    const quantity = Number.isInteger(body?.quantity) && body.quantity > 0
      ? body.quantity
      : 1;

    if (!productId) {
      return NextResponse.json(
        { error: "معرّف المنتج مطلوب" },
        { status: 400 }
      );
    }

    if (startDate && endDate) {
      const start = new Date(`${startDate}T00:00:00`);
      const end = new Date(`${endDate}T00:00:00`);
      if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) {
        return NextResponse.json(
          { error: "تواريخ غير صالحة — النهاية يجب أن تكون بعد البداية" },
          { status: 400 }
        );
      }
    }

    const product = await db.product.findUnique({
      where: { id: productId },
      select: {
        id: true,
        name: true,
        nameAr: true,
        primaryImage: true,
        pricePerDay: true,
        isAvailable: true,
      },
    });
    if (!product) {
      return NextResponse.json({ error: "المنتج غير موجود" }, { status: 404 });
    }
    if (!product.isAvailable) {
      return NextResponse.json(
        { error: "المنتج غير متاح حالياً — انضم لقائمة الانتظار", code: "UNAVAILABLE" },
        { status: 400 }
      );
    }

    // منع التكرار (من القديم) — نفس المنتج بنفس المقاس/اللون يُعد تكراراً
    const existing = await db.cartItem.findFirst({
      where: { userId: user.id, productId: product.id },
    });
    if (existing) {
      return NextResponse.json(
        { error: "المنتج موجود في سلتك مسبقاً", code: "ALREADY_IN_CART" },
        { status: 409 }
      );
    }

    const item = await db.cartItem.create({
      data: {
        userId: user.id,
        productId: product.id,
        productName: product.nameAr ?? product.name ?? null,
        productImage: product.primaryImage,
        // سعر خادمي — تجاهل أي سعر من العميل
        pricePerDay: product.pricePerDay ?? 0,
        startDate,
        endDate,
        quantity,
        size,
        color,
      },
    });

    return NextResponse.json(
      {
        item: {
          id: item.id,
          productId: item.productId,
          productName: item.productName,
          pricePerDay: item.pricePerDay,
          startDate: item.startDate,
          endDate: item.endDate,
          quantity: item.quantity,
        },
      },
      { status: 201 }
    );
  } catch (e) {
    logger.error("api/api/bookings/cart/items", "cart items POST error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر إضافة العنصر للسلة — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
