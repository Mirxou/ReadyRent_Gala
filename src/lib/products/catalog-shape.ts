import { parseJsonArray } from "@/lib/utils";

// ═══════════════════════════════════════════════════════════════
// G2 — مصاد الشكل الكتالوغي (مصدر واحد للواجهتين)
// /api/catalog و /api/products/[id] يجب أن يُخرجا الشبك نفسه الذي
// يستهلكه ProductDialog (views/types.ts CatalogProduct) وإلا فتح
// الرابط العميق ?product=<id> بحوار من شكل مغاير. الدالة نقية
// خادمية (بلا I/O) — الاختبار يستنسخها دون قاعدة.
// ═══════════════════════════════════════════════════════════════

/** صف المنتج بضمّ category و vendor كما تُجلب من Prisma.
 *  pricePerDay/depositAmount يقبلان number|bigint (درع Phase L): على مخطط PG
 *  يصلان bigint من Prisma والدرع الزمني يجعلهما number — toCatalogProduct يحسم. */
export interface CatalogProductRow {
  id: string;
  nameAr: string;
  description: string | null;
  pricePerDay: number | bigint;
  depositAmount: number | bigint;
  images: string;
  primaryImage: string | null;
  locationName: string | null;
  isAvailable: boolean;
  rating: number;
  trustScore: number;
  isPremium: boolean;
  isVerified: boolean;
  listingType: string;
  sizeOptions: string;
  colorOptions: string;
  category: { id: string; nameAr: string; slug: string } | null;
  vendor: { id: string; nameAr: string; isVerified: boolean; rating: number } | null;
}

/** صورة العرض الرئيسية: primary_image ثم is_main من JSON ثم أول صورة. */
export function resolveMainImage(
  primaryImage: string | null,
  imagesJson: string
): string | null {
  const images = parseJsonArray<{ url?: string; is_main?: boolean }>(imagesJson);
  return (
    primaryImage ||
    images.find((i) => i?.is_main)?.url ||
    images[0]?.url ||
    null
  );
}

/** الصف → شبك CatalogProduct (المستخدم في ردود /api/catalog و /api/products/[id]). */
export function toCatalogProduct(
  p: CatalogProductRow,
  wishlistIds: readonly string[] = []
) {
  return {
    id: p.id,
    nameAr: p.nameAr,
    description: p.description,
    pricePerDay: Number(p.pricePerDay), // Number(): درع Phase L
    depositAmount: Number(p.depositAmount),
    primaryImage: resolveMainImage(p.primaryImage, p.images),
    locationName: p.locationName,
    isAvailable: p.isAvailable,
    rating: p.rating,
    trustScore: p.trustScore,
    isPremium: p.isPremium,
    isVerified: p.isVerified,
    listingType: p.listingType,
    sizeOptions: parseJsonArray(p.sizeOptions),
    colorOptions: parseJsonArray(p.colorOptions),
    category: p.category
      ? { id: p.category.id, nameAr: p.category.nameAr, slug: p.category.slug }
      : null,
    vendor: p.vendor
      ? {
          id: p.vendor.id,
          nameAr: p.vendor.nameAr,
          isVerified: p.vendor.isVerified,
          rating: p.vendor.rating,
        }
      : null,
    inWishlist: wishlistIds.includes(p.id),
  };
}
