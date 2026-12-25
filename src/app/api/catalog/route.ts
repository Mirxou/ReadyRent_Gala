import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import { db } from "@/lib/db";
import { optionalSession } from "@/lib/auth-gate";
import { parseJsonArray } from "@/lib/utils";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const categorySlug = searchParams.get("category") ?? "";
    const listingType = searchParams.get("type") ?? ""; // rental | sale
    const q = (searchParams.get("q") ?? "").trim();
    // جلسة اختيارية عبر البوابة — انقطاع القاعدة 503 صادق (لا ضيف وهمي)
    // الجلسة تُستخدم فقط لتخصيص قائمة المفضلة، والزائر مجهول يرى الكتالوج كاملاً
    const gate = await optionalSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    const where: Record<string, unknown> = {};
    if (categorySlug) where.categoryId = categorySlug;
    if (listingType === "rental" || listingType === "sale") {
      where.listingType = listingType;
    }
    if (q) {
      where.OR = [
        { nameAr: { contains: q } },
        { name: { contains: q } },
        { description: { contains: q } },
      ];
    }

    const [products, categories] = await Promise.all([
      db.product.findMany({
        where,
        orderBy: [{ isPremium: "desc" }, { trustScore: "desc" }, { rating: "desc" }],
        take: 60,
        include: { category: true, vendor: true },
      }),
      db.category.findMany({
        orderBy: { productCount: "desc" },
      }),
    ]);

    let wishlistIds: string[] = [];
    if (user) {
      const wl = await db.wishlist.findMany({
        where: { userId: user.id },
        select: { productId: true },
      });
      wishlistIds = wl.map((w) => w.productId);
    }

    return NextResponse.json({
      categories: categories.map((c) => ({
        id: c.id,
        nameAr: c.nameAr,
        slug: c.slug,
        productCount: c.productCount,
      })),
      products: products.map((p) => {
        const images = parseJsonArray<{ url?: string; is_main?: boolean }>(p.images);
        const mainImg =
          p.primaryImage ||
          images.find((i) => i?.is_main)?.url ||
          images[0]?.url ||
          null;
        return {
          id: p.id,
          nameAr: p.nameAr,
          description: p.description,
          pricePerDay: p.pricePerDay,
          depositAmount: p.depositAmount,
          primaryImage: mainImg,
          locationName: p.locationName,
          isAvailable: p.isAvailable,
          rating: p.rating,
          trustScore: p.trustScore,
          isPremium: p.isPremium,
          isVerified: p.isVerified,
          listingType: p.listingType,
          sizeOptions: parseJsonArray(p.sizeOptions),
          colorOptions: parseJsonArray(p.colorOptions),
          category: p.category
            ? { id: p.category.id, nameAr: p.category.nameAr, slug: p.category.slug }
            : null,
          vendor: p.vendor
            ? {
                id: p.vendor.id,
                nameAr: p.vendor.nameAr,
                isVerified: p.vendor.isVerified,
                rating: p.vendor.rating,
              }
            : null,
          inWishlist: wishlistIds.includes(p.id),
        };
      }),
    });
  } catch (e) {
    logger.error("api/catalog", "catalog error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل الكتالوج — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
