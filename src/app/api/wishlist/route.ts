import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ ids: [] });
    }

    const wl = await db.wishlist.findMany({
      where: { userId: user.id },
      select: { productId: true },
    });

    return NextResponse.json({ ids: wl.map((w) => w.productId) });
  } catch (e) {
    console.error("wishlist GET error:", e);
    return NextResponse.json({ ids: [] });
  }
}

/** Toggle a product in the user's wishlist. */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "سجّل الدخول أولاً" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const productId = typeof body?.productId === "string" ? body.productId : "";
    if (!productId) {
      return NextResponse.json({ error: "معرّف المنتج مطلوب" }, { status: 400 });
    }

    const existing = await db.wishlist.findUnique({
      where: { userId_productId: { userId: user.id, productId } },
    });

    if (existing) {
      await db.wishlist.delete({ where: { id: existing.id } });
      return NextResponse.json({ inWishlist: false });
    }

    await db.wishlist.create({ data: { userId: user.id, productId } });
    return NextResponse.json({ inWishlist: true });
  } catch (e) {
    console.error("wishlist POST error:", e);
    return NextResponse.json({ error: "تعذّر تحديث المفضلة" }, { status: 500 });
  }
}
