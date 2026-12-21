import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/auth-gate";
import { VENDOR_AREA_ROLES } from "@/lib/roles";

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
    const gate = await requireRole(req, ...VENDOR_AREA_ROLES);
    if (!gate.ok) return gate.response;
    const user = gate.user;
    const { id } = await params;

    const body = (await req.json().catch(() => null)) as { isAvailable?: boolean } | null;
    if (typeof body?.isAvailable !== "boolean") {
      return NextResponse.json({ error: "بيانات الطلب غير صالحة" }, { status: 400 });
    }

    const vendor = await db.vendor.findFirst({ where: { userId: user.id } });
    if (!vendor) {
      return NextResponse.json({ error: "لا يملك هذا الحساب متجراً مرتبطاً" }, { status: 404 });
    }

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
      error: e instanceof Error ? e.message : String(e),
    });
    return NextResponse.json({ error: "تعذّر تحديث إتاحة المنتج" }, { status: 500 });
  }
}
