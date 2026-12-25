import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireVendor } from "@/lib/vendor-gate";

/**
 * PATCH /api/products/[id]/availability — إتاحة/تعطيل منتج البائع (مسار
 * فرعي بدل إجراء body.action داخل لوحة البائع — اصطلاح الموارد الفرعية
 * الموحد: bookings/[id]/pay|cancel|status نموذجاً).
 * البوابة: منطقة البائع + ملكية المنتج للمتجر.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const body = (await req.json().catch(() => null)) as { isAvailable?: boolean } | null;
    if (typeof body?.isAvailable !== "boolean") {
      return NextResponse.json({ error: "بيانات الطلب غير صالحة" }, { status: 400 });
    }

    // بوابة المتجر المشتركة — جلسة+دور+ربط في استدعاء واحد
    // بلا إشراف: تحديث التوافر مرفوض لمدير بلا متجر
    const gate = await requireVendor(req);
    if (!gate.ok) return gate.response;
    const vendor = gate.vendor;
    const { id } = await params;

    const product = await db.product.findFirst({
      where: { id, vendorId: vendor.id },
    });
    if (!product) {
      return NextResponse.json({ error: "المنتج غير موجود في متجرك" }, { status: 404 });
    }

    const updated = await db.product.update({
      where: { id: product.id },
      data: { isAvailable: body.isAvailable },
    });
    return NextResponse.json({
      ok: true,
      productId: updated.id,
      isAvailable: updated.isAvailable,
    });
  } catch (e) {
    logger.error("api/products/[id]/availability", "availability PATCH error:", {
      error: errorMessage(e),
    });
    return NextResponse.json({ error: "تعذّر تحديث إتاحة المنتج" }, { status: 500 });
  }
}
