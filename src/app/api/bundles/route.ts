import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { parseJsonArray } from "@/lib/utils";

/** GET /api/bundles — العروض المجمّعة (باقات القيمة) */
export async function GET(_req: NextRequest) {
  try {
    const bundles = await db.bundle.findMany({
      orderBy: { discountPercentage: "desc" },
      include: {
        items: {
          orderBy: { order: "asc" },
          include: {
            product: { include: { category: true } },
          },
        },
      },
    });

    return NextResponse.json({
      bundles: bundles.map((b) => {
        const items = b.items
          .slice()
          .sort((a, c) => a.order - c.order)
          .map((it) => ({
            id: it.product.id,
            nameAr: it.product.nameAr,
            primaryImage: it.product.primaryImage,
            pricePerDay: it.product.pricePerDay,
            listingType: it.product.listingType,
            categoryName: it.product.category?.nameAr ?? null,
          }));
        const includes = parseJsonArray<{           nameAr?: string;           label?: string;         }>(b.includes);
        return {
          id: b.id,
          nameAr: b.nameAr,
          descriptionAr: b.descriptionAr,
          discountPercentage: b.discountPercentage,
          totalPrice: b.totalPrice,
          validDays: b.validDays,
          image: b.image,
          includes,
          items,
        };
      }),
    });
  } catch (e) {
    logger.error("api/api/bundles", "bundles error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل الباقات — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
