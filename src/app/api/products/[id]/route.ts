import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import { db } from "@/lib/db";
import { optionalSession } from "@/lib/auth-gate";
import { toCatalogProduct } from "@/lib/products/catalog-shape";

// ═══════════════════════════════════════════════════════════════
// G2 — جلب منتج واحد للرابط العميق /?product=<id>
// GET /api/products/[id] — علني للقراءة كالكتالوج نفسه (منتج
// نشط/غير نشط كليهما — الكتالوج لا يفلتر isAvailable والحوار يعرض
// حالة «غير متاح» صادقة). الجلسة الاختيارية تُستخدم فقط لعلم
// inWishlist. الشبك = شبك /api/catalog حرفياً (toCatalogProduct
// المشترك) فحوار ProductDialog يفتح من الرابط العميق كأنه من
// الكتالوج مباشرة.
// ═══════════════════════════════════════════════════════════════
export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await ctx.params;
    if (!id || id.length > 64) {
      return NextResponse.json({ error: "معرّف منتج غير صالح" }, { status: 400 });
    }

    // جلسة اختيارية عبر البوابة — انقطاع القاعدة 503 صادق (لا ضيف وهمي)
    const gate = await optionalSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    const product = await db.product.findUnique({
      where: { id },
      include: { category: true, vendor: true },
    });

    if (!product) {
      return NextResponse.json(
        { error: "المنتج غير موجود" },
        { status: 404 }
      );
    }

    let inWishlist = false;
    if (user) {
      const wl = await db.wishlist.findFirst({
        where: { userId: user.id, productId: product.id },
        select: { productId: true },
      });
      inWishlist = !!wl;
    }

    return NextResponse.json({
      product: toCatalogProduct(product, inWishlist ? [product.id] : []),
    });
  } catch (e) {
    logger.error("api/products/[id]", "single product error:", {
      error: errorMessage(e),
    });
    return NextResponse.json(
      { error: "تعذّر تحميل المنتج — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
