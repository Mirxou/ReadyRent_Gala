import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";

const MAX_DAYS = 365; // سقف احترازي لمدة الحساب

/**
 * POST /api/bundles/[id]/calculate-price — حساب سعر الباقة لعدد أيام.
 * حساب القديم حرفياً: مجموع (سعر اليوم × الأيام) لكل منتج − خصم الباقة
 * (الخصم مقرَّب نحو الأسفل — Math.floor كما في حجز الباقات القديم).
 * الجسم: { days } — عام بلا مصادقة.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await req.json().catch(() => null);
    const days = Number(body?.days);

    if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) {
      return NextResponse.json(
        { error: `عدد الأيام يجب أن يكون بين 1 و ${MAX_DAYS}` },
        { status: 400 }
      );
    }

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
                pricePerDay: true,
                isAvailable: true,
              },
            },
          },
        },
      },
    });

    if (!bundle) {
      return NextResponse.json({ error: "الباقة غير موجودة" }, { status: 404 });
    }
    if (bundle.items.length === 0) {
      return NextResponse.json({ error: "الباقة فارغة" }, { status: 400 });
    }

    // مجموع الإيجار الفردي لكل منتجات الباقة (حرفي من القديم)
    let subtotal = 0;
    const items = bundle.items.map((it) => {
      const dailyRate = it.product.pricePerDay;
      const itemTotal = dailyRate * days;
      subtotal += itemTotal;
      return {
        productId: it.product.id,
        nameAr: it.product.nameAr ?? it.product.name ?? "منتج",
        dailyRate,
        days,
        itemTotal,
        isAvailable: it.product.isAvailable,
      };
    });

    // خصم الباقة (حرفي من القديم: Math.floor على نسبة الخصم)
    const discountPercentage = bundle.discountPercentage;
    const discount = Math.floor((subtotal * discountPercentage) / 100);
    const total = subtotal - discount;

    return NextResponse.json({
      bundleId: bundle.id,
      bundleNameAr: bundle.nameAr,
      days,
      subtotal,
      discountPercentage,
      discount,
      total,
      savings: discount,
      items,
    });
  } catch (e) {
    logger.error("api/api/bundles/[id]/calculate-price", "bundle calculate-price error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر حساب سعر الباقة — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
