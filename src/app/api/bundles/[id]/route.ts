import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { parseJsonArray } from "@/lib/utils";

/**
 * GET /api/bundles/[id] — تفاصيل باقة مع لقطات منتجاتها (منقول من القديم).
 * عام بلا مصادقة — نفس شكل قائمة الباقات النشطة مع حقول إضافية للتوفر.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    const bundle = await db.bundle.findUnique({
      where: { id },
      include: {
        items: {
          orderBy: { order: "asc" },
          include: {
            product: {
              select: {
                id: true,
                nameAr: true,
                name: true,
                primaryImage: true,
                pricePerDay: true,
                depositAmount: true,
                isAvailable: true,
                listingType: true,
                category: { select: { nameAr: true } },
              },
            },
          },
        },
      },
    });

    if (!bundle) {
      return NextResponse.json({ error: "الباقة غير موجودة" }, { status: 404 });
    }

    const includes = parseJsonArray<{       nameAr?: string;       label?: string;     }>(bundle.includes);

    return NextResponse.json({
      bundle: {
        id: bundle.id,
        nameAr: bundle.nameAr,
        descriptionAr: bundle.descriptionAr,
        discountPercentage: bundle.discountPercentage,
        totalPrice: bundle.totalPrice,
        validDays: bundle.validDays,
        image: bundle.image,
        includes,
        items: bundle.items.map((it) => ({
          id: it.product.id,
          nameAr: it.product.nameAr ?? it.product.name ?? "منتج",
          primaryImage: it.product.primaryImage,
          pricePerDay: it.product.pricePerDay,
          depositAmount: it.product.depositAmount,
          isAvailable: it.product.isAvailable,
          listingType: it.product.listingType,
          categoryName: it.product.category?.nameAr ?? null,
        })),
      },
    });
  } catch (e) {
    logger.error("api/api/bundles/[id]", "bundle detail error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل تفاصيل الباقة — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
