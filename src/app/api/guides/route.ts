import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { parseJsonArray } from "@/lib/utils";

/** GET /api/guides — الدليل المحلي: الفئات + الخدمات + الحرفيون */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const categorySlug = searchParams.get("category") ?? "";

    const where: Record<string, unknown> = {};
    if (categorySlug) {
      const cat = await db.localGuideCategory.findUnique({
        where: { slug: categorySlug },
      });
      if (cat) where.categoryId = cat.id;
    }

    const [categories, services, artisans] = await Promise.all([
      db.localGuideCategory.findMany({
        orderBy: { serviceCount: "desc" },
      }),
      db.localGuideService.findMany({
        where,
        orderBy: [{ featured: "desc" }, { rating: "desc" }],
        take: 60,
        include: { category: true },
      }),
      db.artisan.findMany({
        orderBy: [{ isVerified: "desc" }, { rating: "desc" }],
        take: 30,
      }),
    ]);

    return NextResponse.json({
      categories: categories.map((c) => ({
        id: c.id,
        nameAr: c.nameAr,
        slug: c.slug,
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
      artisans: artisans.map((a) => ({
        id: a.id,
        nameAr: a.nameAr,
        specialtyAr: a.specialtyAr,
        rating: a.rating,
        location: a.location,
        avatar: a.avatar,
        bioAr: a.bioAr,
        isVerified: a.isVerified,
        trustScore: a.trustScore,
        completedOrders: a.completedOrders,
        specialties: parseJsonArray<string>(a.specialties),
        responseTime: a.responseTime,
      })),
    });
  } catch (e) {
    logger.error("api/api/guides", "guides error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل الدليل المحلي — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
