import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";

// ═══════════════════════════════════════════════════════════════════
// Services API — تصفح عام لخدمات المناسبات (نقل من القديم)
// القديم: /api/services + /api/services/categories (مسارَان) —
// الجديد: مسار واحد يجمع الفئات والخدمات (نفس نمط /api/guides).
// ═══════════════════════════════════════════════════════════════════

/** GET /api/services — الفئات + الخدمات، مع تصفية ?category= وبحث ?q= (مفردات البحث الموحّدة) */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const categorySlug = searchParams.get("category") ?? "";
    const search = (searchParams.get("q") ?? "").trim();
    const limitParam = parseInt(searchParams.get("limit") ?? "", 10);
    const limit =
      Number.isInteger(limitParam) && limitParam > 0
        ? Math.min(limitParam, 100)
        : 60;

    // من القديم: تصفية علاقة الفئة بالـ slug مباشرة
    // (slug غير موجود → لا نتائج، أدق من تجاهل الفلتر)
    const where: Record<string, unknown> = {};
    if (categorySlug) {
      where.category = { slug: categorySlug };
    }
    if (search) {
      where.OR = [
        { name: { contains: search } },
        { nameAr: { contains: search } },
        { descriptionAr: { contains: search } },
        { descriptionEn: { contains: search } },
        { city: { contains: search } },
      ];
    }

    const [categories, services] = await Promise.all([
      db.localGuideCategory.findMany({
        orderBy: { serviceCount: "desc" },
      }),
      db.localGuideService.findMany({
        where,
        orderBy: [{ featured: "desc" }, { rating: "desc" }],
        take: limit,
        include: { category: true },
      }),
    ]);

    return NextResponse.json({
      categories: categories.map((c) => ({
        id: c.id,
        nameAr: c.nameAr,
        nameEn: c.nameEn,
        slug: c.slug,
        icon: c.icon,
        serviceCount: c.serviceCount,
      })),
      services: services.map((s) => ({
        id: s.id,
        nameAr: s.nameAr,
        city: s.city,
        rating: s.rating,
        reviewCount: s.reviewCount,
        priceRange: s.priceRange,
        imageUrl: s.imageUrl,
        descriptionAr: s.descriptionAr,
        phone: s.phone,
        whatsapp: s.whatsapp,
        isVerified: s.isVerified,
        featured: s.featured,
        category: s.category
          ? { id: s.category.id, nameAr: s.category.nameAr, slug: s.category.slug }
          : null,
      })),
    });
  } catch (e) {
    logger.error("api/api/services", "services GET error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل الخدمات — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
