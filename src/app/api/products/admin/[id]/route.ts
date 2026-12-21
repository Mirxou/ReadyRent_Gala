import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { isStaff, canManageCatalog, isVendor } from "@/lib/roles";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { parseJsonArray } from "@/lib/utils";

/**
 * منتج واحد — GET: عرض المنتج كاملاً (المالك البائع أو الإدارة).
 * PATCH: تحديث الحقول المسموح بها بنفس قواعد الإنشاء.
 * DELETE: حذف نهائي مرفوض أثناء وجود حجوزات نشطة (409) — منطق
 * النسخة القديمة منقول حرفياً مع تصحيح ملكية البائع (products.vendorId
 * يشير إلى vendors.id فيُقارن بصفّ المتجر المرتبط بالحساب عبر userId).
 */

const MAX_NAME_LEN = 120;
const MAX_DESC_LEN = 2000;
const MAX_LOCATION_LEN = 120;

type RouteCtx = { params: Promise<{ id: string }> };

/** ملكية البائع: منتج ينتمي لصفّ المتجر المرتبط بحساب الجلسة */
async function vendorOwnsProduct(productVendorId: string | null, userId: string) {
  if (!productVendorId) return false;
  const vendorRow = await db.vendor.findFirst({
    where: { userId },
    select: { id: true },
  });
  return !!vendorRow && vendorRow.id === productVendorId;
}

export async function GET(req: NextRequest, ctx: RouteCtx) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    if (!canManageCatalog(user.role)) {
      return NextResponse.json(
        { error: "هذه الصفحة مخصّصة للإدارة والبائعين" },
        { status: 403 }
      );
    }

    const { id } = await ctx.params;
    const product = await db.product.findUnique({
      where: { id },
      include: { category: { select: { id: true, nameAr: true, slug: true } } },
    });
    if (!product) {
      return NextResponse.json({ error: "المنتج غير موجود" }, { status: 404 });
    }

    if (isVendor(user.role) && !(await vendorOwnsProduct(product.vendorId, user.id))) {
      return NextResponse.json(
        { error: "هذا المنتج لا ينتمي لمتجرك" },
        { status: 403 }
      );
    }

    return NextResponse.json({
      id: product.id,
      name: product.name,
      nameAr: product.nameAr,
      slug: product.slug,
      description: product.description,
      pricePerDay: product.pricePerDay,
      depositAmount: product.depositAmount,
      primaryImage: product.primaryImage,
      images: parseJsonArray(product.images),
      sizeOptions: parseJsonArray(product.sizeOptions),
      colorOptions: parseJsonArray(product.colorOptions),
      locationName: product.locationName,
      listingType: product.listingType,
      isAvailable: product.isAvailable,
      isPremium: product.isPremium,
      rating: product.rating,
      categoryId: product.categoryId,
      category: product.category
        ? { id: product.category.id, nameAr: product.category.nameAr, slug: product.category.slug }
        : null,
      vendorId: product.vendorId,
      createdAt: product.createdAt.toISOString(),
      updatedAt: product.updatedAt.toISOString(),
    });
  } catch (e) {
    logger.error("api/api/products/admin/[id]", "products/admin/[id] GET error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل المنتج" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest, ctx: RouteCtx) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    if (!canManageCatalog(user.role)) {
      return NextResponse.json(
        { error: "هذه الصفحة مخصّصة للإدارة والبائعين" },
        { status: 403 }
      );
    }

    const { id } = await ctx.params;
    const existing = await db.product.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "المنتج غير موجود" }, { status: 404 });
    }

    if (isVendor(user.role) && !(await vendorOwnsProduct(existing.vendorId, user.id))) {
      return NextResponse.json(
        { error: "هذا المنتج لا ينتمي لمتجرك" },
        { status: 403 }
      );
    }

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
    }

    const updateData: Record<string, unknown> = {};

    if (body.name !== undefined) {
      if (typeof body.name !== "string" || !body.name.trim()) {
        return NextResponse.json(
          { error: "الاسم اللاتيني لا يمكن أن يكون فارغاً" },
          { status: 400 }
        );
      }
      if (body.name.trim().length > MAX_NAME_LEN) {
        return NextResponse.json(
          { error: `الاسم طويل جداً (الحد ${MAX_NAME_LEN} حرفاً)` },
          { status: 400 }
        );
      }
      updateData.name = body.name.trim();
    }
    if (body.nameAr !== undefined) {
      if (typeof body.nameAr !== "string" || !body.nameAr.trim()) {
        return NextResponse.json(
          { error: "الاسم بالعربية لا يمكن أن يكون فارغاً" },
          { status: 400 }
        );
      }
      if (body.nameAr.trim().length > MAX_NAME_LEN) {
        return NextResponse.json(
          { error: `الاسم طويل جداً (الحد ${MAX_NAME_LEN} حرفاً)` },
          { status: 400 }
        );
      }
      updateData.nameAr = body.nameAr.trim();
    }
    if (body.description !== undefined) {
      if (typeof body.description !== "string" || body.description.length > MAX_DESC_LEN) {
        return NextResponse.json(
          { error: `الوصف طويل جداً (الحد ${MAX_DESC_LEN} حرفاً)` },
          { status: 400 }
        );
      }
      updateData.description = body.description.trim() || null;
    }
    if (body.pricePerDay !== undefined) {
      if (
        typeof body.pricePerDay !== "number" ||
        !Number.isInteger(body.pricePerDay) ||
        body.pricePerDay <= 0
      ) {
        return NextResponse.json(
          { error: "السعر اليومي يجب أن يكون عدداً صحيحاً أكبر من صفر" },
          { status: 400 }
        );
      }
      updateData.pricePerDay = body.pricePerDay;
    }
    if (body.depositAmount !== undefined) {
      if (
        typeof body.depositAmount !== "number" ||
        !Number.isInteger(body.depositAmount) ||
        body.depositAmount < 0
      ) {
        return NextResponse.json(
          { error: "الوديعة يجب أن تكون عدداً صحيحاً غير سالب" },
          { status: 400 }
        );
      }
      updateData.depositAmount = body.depositAmount;
    }
    if (body.listingType !== undefined) {
      if (body.listingType !== "rental" && body.listingType !== "sale") {
        return NextResponse.json(
          { error: "نوع الإدراج يجب أن يكون إيجاراً أو بيعاً" },
          { status: 400 }
        );
      }
      updateData.listingType = body.listingType;
    }
    if (body.locationName !== undefined) {
      if (typeof body.locationName !== "string" || body.locationName.length > MAX_LOCATION_LEN) {
        return NextResponse.json(
          { error: `الموقع طويل جداً (الحد ${MAX_LOCATION_LEN} حرفاً)` },
          { status: 400 }
        );
      }
      updateData.locationName = body.locationName.trim() || null;
    }
    if (body.primaryImage !== undefined) {
      if (body.primaryImage !== null && typeof body.primaryImage !== "string") {
        return NextResponse.json(
          { error: "صورة المنتج يجب أن تكون رابطاً نصياً" },
          { status: 400 }
        );
      }
      const img = typeof body.primaryImage === "string" ? body.primaryImage.trim() : "";
      updateData.primaryImage = img || null;
    }
    if (body.categoryId !== undefined) {
      if (typeof body.categoryId !== "string" || !body.categoryId) {
        return NextResponse.json({ error: "التصنيف مطلوب" }, { status: 400 });
      }
      const category = await db.category.findUnique({ where: { id: body.categoryId } });
      if (!category) {
        return NextResponse.json(
          { error: "التصنيف غير موجود" },
          { status: 400 }
        );
      }
      updateData.categoryId = body.categoryId;
    }
    if (body.isAvailable !== undefined) {
      if (typeof body.isAvailable !== "boolean") {
        return NextResponse.json(
          { error: "قيمة الإتاحة غير صالحة" },
          { status: 400 }
        );
      }
      updateData.isAvailable = body.isAvailable;
    }
    if (body.isPremium !== undefined && isStaff(user.role)) {
      if (typeof body.isPremium !== "boolean") {
        return NextResponse.json(
          { error: "قيمة التمييز غير صالحة" },
          { status: 400 }
        );
      }
      updateData.isPremium = body.isPremium;
    }
    // الحقول JSON تُخزّن كسلاسل
    if (body.images !== undefined) {
      updateData.images = Array.isArray(body.images)
        ? JSON.stringify(body.images)
        : String(body.images);
    }
    if (body.sizeOptions !== undefined) {
      updateData.sizeOptions = Array.isArray(body.sizeOptions)
        ? JSON.stringify(body.sizeOptions)
        : String(body.sizeOptions);
    }
    if (body.colorOptions !== undefined) {
      updateData.colorOptions = Array.isArray(body.colorOptions)
        ? JSON.stringify(body.colorOptions)
        : String(body.colorOptions);
    }
    if (body.slug !== undefined && isStaff(user.role)) {
      const slug = String(body.slug).trim();
      if (slug && slug !== existing.slug) {
        const clash = await db.product.findUnique({ where: { slug } });
        if (clash && clash.id !== existing.id) {
          return NextResponse.json(
            { error: "الرابط اللطيف مستخدم بالفعل" },
            { status: 400 }
          );
        }
      }
      updateData.slug = slug || existing.slug;
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ error: "لا حقول للتحديث" }, { status: 400 });
    }

    const updated = await db.product.update({ where: { id }, data: updateData });
    return NextResponse.json({
      id: updated.id,
      name: updated.name,
      nameAr: updated.nameAr,
      pricePerDay: updated.pricePerDay,
      depositAmount: updated.depositAmount,
      listingType: updated.listingType,
      isAvailable: updated.isAvailable,
    });
  } catch (e) {
    logger.error("api/api/products/admin/[id]", "products/admin/[id] PUT error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تحديث المنتج" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest, ctx: RouteCtx) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    if (!canManageCatalog(user.role)) {
      return NextResponse.json(
        { error: "هذه الصفحة مخصّصة للإدارة والبائعين" },
        { status: 403 }
      );
    }

    const { id } = await ctx.params;
    const existing = await db.product.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "المنتج غير موجود" }, { status: 404 });
    }

    // البائع يحذف منتجاته فقط
    if (isVendor(user.role) && !(await vendorOwnsProduct(existing.vendorId, user.id))) {
      return NextResponse.json(
        { error: "هذا المنتج لا ينتمي لمتجرك" },
        { status: 403 }
      );
    }

    // حارس النسخة القديمة حرفياً: لا حذف مع حجوزات نشطة
    const activeBookings = await db.booking.count({
      where: {
        productId: id,
        status: { in: ["pending", "confirmed", "active"] },
      },
    });
    if (activeBookings > 0) {
      return NextResponse.json(
        {
          error: `لا يمكن حذف منتج مرتبط بـ ${activeBookings} حجز نشط — ألغِ الحجوزات أولاً`,
        },
        { status: 409 }
      );
    }

    await db.product.delete({ where: { id } });
    return NextResponse.json({ ok: true, id });
  } catch (e) {
    logger.error("api/api/products/admin/[id]", "products/admin/[id] DELETE error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر حذف المنتج" },
      { status: 500 }
    );
  }
}
