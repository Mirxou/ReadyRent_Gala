import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { parseJsonArray } from "@/lib/utils";
// PHASE-I1: بحث غير حسّاس لحالة الأحرف على كل موفّر (SQLite/PG)
import { ciContains } from "@/lib/db-search";

/** منقول من القديم: 20 افتراضياً و50 كحدّ أقصى (إصلاح P1 لسقف الصفحة). */
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
/** أقصى عدد خدمات تُرفق بكل حرفي داخل حوار التفاصيل. */
const MAX_SERVICES_PER_ARTISAN = 8;

/**
 * GET /api/artisans — دليل الحرفيين (منقول من api/artisans/artisans القديم).
 * معاملات الاستعلام:
 *   - ?q=        بحث حر (الاسم / الصنعة / الوسوم)
 *   - ?category= مرشّح الصنعة (عربي أو لاتيني)
 *   - ?limit=    سقف النتائج (افتراضي 20، أقصى 50)
 *
 * لا توجد علاقة مباشرة بين Artisan و LocalGuideService في المخطط،
 * لذا تُرفق "خدمات مرتبطة" بكل حرفي بمطابقة الولاية أو الصنعة —
 * كي يبقى نموذج الحجز المصغّر (/api/services/book) فعّالاً في حوار التفاصيل.
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const q = (searchParams.get("q") ?? "").trim();
    const category = (searchParams.get("category") ?? "").trim();
    const parsedLimit = parseInt(searchParams.get("limit") ?? "", 10);
    const limit =
      Number.isFinite(parsedLimit) && parsedLimit > 0
        ? Math.min(parsedLimit, MAX_LIMIT)
        : DEFAULT_LIMIT;

    // دمج المرشّحات بـ AND (إصلاح دمج OR الخاطئ في القديم)
    const conditions: Prisma.ArtisanWhereInput[] = [];
    if (q) {
      conditions.push({
        OR: [
          { name: ciContains(q) },
          { nameAr: ciContains(q) },
          { specialty: ciContains(q) },
          { specialtyAr: ciContains(q) },
          { specialties: ciContains(q) },
        ],
      });
    }
    if (category) {
      conditions.push({
        OR: [
          { specialty: ciContains(category) },
          { specialtyAr: ciContains(category) },
          { specialties: ciContains(category) },
        ],
      });
    }
    const where: Prisma.ArtisanWhereInput =
      conditions.length > 0 ? { AND: conditions } : {};

    const artisans = await db.artisan.findMany({
      where,
      orderBy: [{ isVerified: "desc" }, { rating: "desc" }],
      take: limit,
    });

    // خدمات الدليل: نفس الولاية أو تطابق صنعة الحرفي مع اسم/وصف الخدمة
    const services = artisans.length
      ? await db.localGuideService.findMany({
          orderBy: [{ featured: "desc" }, { rating: "desc" }],
          take: 120,
        })
      : [];

    return NextResponse.json({
      artisans: artisans.map((a) => {
        const specialties = parseJsonArray<string>(a.specialties);
        const craftTags = [a.specialtyAr, ...specialties].filter(
          (tag): tag is string => typeof tag === "string" && tag.length > 0
        );

        const related = services
          .filter((s) => {
            const sameWilaya =
              a.location !== null &&
              s.city !== null &&
              a.location.trim() === s.city.trim();
            const craftMatch = craftTags.some(
              (tag) =>
                s.nameAr.includes(tag) || (s.descriptionAr ?? "").includes(tag)
            );
            return sameWilaya || craftMatch;
          })
          .slice(0, MAX_SERVICES_PER_ARTISAN);

        return {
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
          specialties,
          responseTime: a.responseTime,
          services: related.map((s) => ({
            id: s.id,
            nameAr: s.nameAr,
            city: s.city,
            rating: s.rating,
            reviewCount: s.reviewCount,
            priceRange: s.priceRange,
            descriptionAr: s.descriptionAr,
            phone: s.phone,
            whatsapp: s.whatsapp,
            isVerified: s.isVerified,
          })),
        };
      }),
    });
  } catch (e) {
    logger.error("api/artisans", "artisans error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل دليل الحرفيين — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
