import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { requireSession } from "@/lib/auth-gate";

export async function GET(req: NextRequest) {
  try {
    // جلسة اختيارية (مسار عام) — خارج البوابة الإلزامية
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ ids: [], products: [] });
    }

    // إضافة تجميعية (2-b): مع بقاء «ids» كما هو لكل المستهلكين الحاليين،
    // نضمّن بطاقات المنتجات الكاملة لقسم «سجل الأماني» في لوحة الثقة —
    // حتى لا يضطر الواجهة لطلب الكتالوج كاملاً لرسم قائمة صغيرة.
    const wl = await db.wishlist.findMany({
      where: { userId: user.id },
      select: {
        productId: true,
        product: {
          select: {
            id: true,
            name: true,
            nameAr: true,
            pricePerDay: true,
            primaryImage: true,
            isAvailable: true,
            listingType: true,
            rating: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 60,
    });

    const products = wl
      .map((w) => w.product)
      .filter((p): p is NonNullable<typeof p> => p !== null)
      .map((p) => ({
        id: p.id,
        name: p.nameAr || p.name,
        pricePerDay: p.pricePerDay,
        image: p.primaryImage,
        isAvailable: p.isAvailable,
        listingType: p.listingType,
        rating: p.rating,
      }));

    return NextResponse.json({ ids: wl.map((w) => w.productId), products });
  } catch (e) {
    logger.error("api/wishlist", "wishlist GET error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ ids: [], products: [] });
  }
}

/** Toggle a product in the user's wishlist. */
export async function POST(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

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
    return NextResponse.json({ inWishlist: true }, { status: 201 });
  } catch (e) {
    logger.error("api/wishlist", "wishlist POST error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ error: "تعذّر تحديث المفضلة" }, { status: 500 });
  }
}
