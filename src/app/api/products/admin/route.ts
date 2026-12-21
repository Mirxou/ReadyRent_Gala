import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { canManageCatalog, isVendor } from "@/lib/roles";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { parseJsonArray } from "@/lib/utils";
import { checkCreateRateLimit, getClientIp } from "@/lib/rate-limiter";

/**
 * إدارة المنتجات — GET: قائمة المنتجات للإدارة (المدير/الموظف يران كل
 * المنتجات حتى 100، الأحدث أولاً؛ البائع يرى فقط منتجات متجره المرتبط
 * بحسابه عبر Vendor.userId — وإلا 403). POST: إنشاء منتج (مدير أو بائع)
 * بمنطق التحقق المنقول حرفياً من النسخة القديمة مع حدود إضافية للحقول.
 * الأموال بالدينار الجزائري الكامل (أعداد صحيحة).
 */

const MAX_NAME_LEN = 120;
const MAX_DESC_LEN = 2000;
const MAX_LOCATION_LEN = 120;

/** استخراج الصورة الرئيسية: primaryImage أو أول صورة من مصفوفة images */
function resolveMainImage(primaryImage: string | null, imagesRaw: string): string | null {
  if (primaryImage) return primaryImage;
  const images = parseJsonArray<{ url?: string; is_main?: boolean }>(imagesRaw);
  return images.find((i) => i?.is_main)?.url ?? images[0]?.url ?? null;
}

export async function GET(req: NextRequest) {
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

    // البائع الحقيقي يُربط عبر userId → منتجات متجره فقط
    const where: Record<string, unknown> = {};
    if (isVendor(user.role)) {
      const vendorRow = await db.vendor.findFirst({
        where: { userId: user.id },
        select: { id: true },
      });
      if (!vendorRow) {
        return NextResponse.json(
          { error: "لا يملك هذا الحساب متجراً مرتبطاً" },
          { status: 403 }
        );
      }
      where.vendorId = vendorRow.id;
    }

    const products = await db.product.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        category: { select: { nameAr: true } },
        vendor: { select: { nameAr: true } },
      },
    });

    // الحقول التي تحتاجها واجهة البائع (أسماء camelCase، بلا مغلّف)
    return NextResponse.json(
      products.map((p) => ({
        id: p.id,
        nameAr: p.nameAr,
        name: p.name,
        pricePerDay: p.pricePerDay,
        depositAmount: p.depositAmount,
        isAvailable: p.isAvailable,
        rating: p.rating,
        listingType: p.listingType,
        categoryId: p.categoryId,
        categoryName: p.category?.nameAr ?? null,
        vendorNameAr: p.vendor?.nameAr ?? null,
        primaryImage: resolveMainImage(p.primaryImage, p.images),
      }))
    );
  } catch (e) {
    logger.error("api/api/products/admin", "products/admin GET error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل المنتجات" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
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

    // حد الإنشاء (20 / دقيقة / IP) — مثل حجوزات/نزاعات/مراجعات
    const ip = getClientIp(req);
    const limit = await checkCreateRateLimit(ip);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "عدد كبير من المحاولات — انتظر قليلاً ثم أعد المحاولة" },
        { status: 429 }
      );
    }

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
    }

    // ── التحقق (منطق النسخة القديمة + حدود الحقول) ──
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const nameAr = typeof body.nameAr === "string" ? body.nameAr.trim() : "";
    if (!name && !nameAr) {
      return NextResponse.json(
        { error: "اسم المنتج مطلوب (عربي أو لاتيني)" },
        { status: 400 }
      );
    }
    if (name.length > MAX_NAME_LEN || nameAr.length > MAX_NAME_LEN) {
      return NextResponse.json(
        { error: `اسم المنتج طويل جداً (الحد ${MAX_NAME_LEN} حرفاً)` },
        { status: 400 }
      );
    }

    const pricePerDay = body.pricePerDay;
    if (
      typeof pricePerDay !== "number" ||
      !Number.isInteger(pricePerDay) ||
      pricePerDay <= 0
    ) {
      return NextResponse.json(
        { error: "السعر اليومي يجب أن يكون عدداً صحيحاً أكبر من صفر" },
        { status: 400 }
      );
    }

    let depositAmount: number | undefined;
    if (body.depositAmount !== undefined && body.depositAmount !== null) {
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
      depositAmount = body.depositAmount;
    }

    const listingType = typeof body.listingType === "string" ? body.listingType : "rental";
    if (listingType !== "rental" && listingType !== "sale") {
      return NextResponse.json(
        { error: "نوع الإدراج يجب أن يكون إيجاراً أو بيعاً" },
        { status: 400 }
      );
    }

    const description =
      typeof body.description === "string" ? body.description.trim() : "";
    if (description.length > MAX_DESC_LEN) {
      return NextResponse.json(
        { error: `الوصف طويل جداً (الحد ${MAX_DESC_LEN} حرفاً)` },
        { status: 400 }
      );
    }

    const locationName =
      typeof body.locationName === "string" ? body.locationName.trim() : "";
    if (locationName.length > MAX_LOCATION_LEN) {
      return NextResponse.json(
        { error: `الموقع طويل جداً (الحد ${MAX_LOCATION_LEN} حرفاً)` },
        { status: 400 }
      );
    }

    const categoryId = typeof body.categoryId === "string" ? body.categoryId : "";
    if (!categoryId) {
      return NextResponse.json({ error: "التصنيف مطلوب" }, { status: 400 });
    }
    const category = await db.category.findUnique({ where: { id: categoryId } });
    if (!category) {
      return NextResponse.json(
        { error: "التصنيف غير موجود" },
        { status: 400 }
      );
    }

    // الصور: مصفوفة اختيارية (تُخزّن JSON) أو سلسلة JSON صالحة
    let imagesJson = "[]";
    if (Array.isArray(body.images)) {
      imagesJson = JSON.stringify(body.images);
    } else if (typeof body.images === "string" && body.images.trim()) {
      try {
        JSON.parse(body.images);
        imagesJson = body.images;
      } catch {
        return NextResponse.json(
          { error: "صيغة الصور غير صالحة" },
          { status: 400 }
        );
      }
    }

    const primaryImage =
      typeof body.primaryImage === "string" && body.primaryImage.trim()
        ? body.primaryImage.trim()
        : null;

    // ── الرابط اللطيف (slug فريد) ──
    const baseSlug =
      (typeof body.slug === "string" && body.slug) ||
      name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
    let slug = baseSlug || `product-${Date.now()}`;
    if (await db.product.findUnique({ where: { slug } })) {
      slug = `${slug}-${Date.now()}`;
    }

    // ── حلّ المتجر: البائع يُربط بصفّ Vendor عبر userId ──
    // (منطق النسخة القديمة: حساب بائع بلا ملف متجر → يُنشأ الملف الآن)
    let vendorId: string | null = null;
    if (isVendor(user.role)) {
      const linked = await db.vendor.findFirst({
        where: { userId: user.id },
        select: { id: true },
      });
      if (linked) {
        vendorId = linked.id;
      } else {
        const vendorUser = await db.user.findUnique({
          where: { id: user.id },
          select: { firstName: true, lastName: true, username: true, email: true },
        });
        const fallbackName =
          (vendorUser &&
            [vendorUser.firstName, vendorUser.lastName].filter(Boolean).join(" ")) ||
          vendorUser?.username ||
          vendorUser?.email ||
          "مورد";
        const created = await db.vendor.create({
          data: {
            name: fallbackName,
            nameAr: fallbackName,
            userId: user.id,
            isActive: true,
            joinedDate: new Date().toISOString().slice(0, 10),
          },
        });
        vendorId = created.id;
      }
    } else {
      vendorId = typeof body.vendorId === "string" ? body.vendorId : null;
    }

    const product = await db.product.create({
      data: {
        name: name || nameAr,
        nameAr: nameAr || name,
        description: description || null,
        pricePerDay,
        depositAmount: depositAmount ?? 5000,
        primaryImage,
        images: imagesJson,
        sizeOptions: "[]",
        colorOptions: "[]",
        isAvailable: true, // افتراضيّاً متاح للعرض
        listingType,
        locationName: locationName || null,
        slug,
        categoryId,
        vendorId,
        // افتراضيات المخطط: rating=0, trustScore=0, isPremium=false, isVerified=false
      },
    });

    return NextResponse.json(
      {
        id: product.id,
        name: product.name,
        nameAr: product.nameAr,
        slug: product.slug,
        pricePerDay: product.pricePerDay,
        depositAmount: product.depositAmount,
        listingType: product.listingType,
        categoryId: product.categoryId,
        vendorId: product.vendorId,
        isAvailable: product.isAvailable,
      },
      { status: 201 }
    );
  } catch (e) {
    logger.error("api/api/products/admin", "products/admin POST error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر إنشاء المنتج" },
      { status: 500 }
    );
  }
}
