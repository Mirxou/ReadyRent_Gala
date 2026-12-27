// ═══════════════════════════════════════════════════════════════
// G2 — اختبارات مصاد الشكل الكتالوغي (src/lib/products/catalog-shape.ts)
// خالصة بلا DB — صفوف كأنها من Prisma. العقد المثبت:
//   • toCatalogProduct يُخرج الشبك الذي يستهلكه ProductDialog حرفياً
//   • resolveMainImage: primary_image ثم is_main ثم أول صورة (سلّم
//     الاسترجاع نفسه الذي كان في /api/catalog قبل الاستخراج)
//   • inWishlist يُشتق من قائمة المنتجات المفضلة فقط
//   • الحقول JSON (sizes/colors) تُحلَّل من النص المخزن
// العقد يحرس رابط /?product=<id>: لو انحرف الشكل انحرف الحوار.
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect } from "bun:test";
import {
  toCatalogProduct,
  resolveMainImage,
  type CatalogProductRow,
} from "@/lib/products/catalog-shape";

function sampleRow(overrides: Partial<CatalogProductRow> = {}): CatalogProductRow {
  return {
    id: "prod_1",
    nameAr: "قفطان ملكي ذهبي",
    description: "قفطان فاخر للحفلات",
    pricePerDay: 3500,
    depositAmount: 5000,
    images: '[{"id":1,"url":"/images/seed/products/prod-03.png","is_main":true}]',
    primaryImage: "/images/seed/products/prod-03.png",
    locationName: "الجزائر الوسطى",
    isAvailable: true,
    rating: 4.8,
    trustScore: 90,
    isPremium: true,
    isVerified: true,
    listingType: "rental",
    sizeOptions: '["S","M","L"]',
    colorOptions: "[]",
    category: { id: "cat_1", nameAr: "الأزياء الفاخرة", slug: "fashion" },
    vendor: { id: "v_1", nameAr: "بائع الأصالة", isVerified: true, rating: 4.9 },
    ...overrides,
  };
}

describe("toCatalogProduct — الشبك الموحد (G2)", () => {
  test("الشبك الكامل يطابق شبك /api/catalog القديم حقلاً بحقل", () => {
    const out = toCatalogProduct(sampleRow(), ["prod_1"]);
    expect(out).toEqual({
      id: "prod_1",
      nameAr: "قفطان ملكي ذهبي",
      description: "قفطان فاخر للحفلات",
      pricePerDay: 3500,
      depositAmount: 5000,
      primaryImage: "/images/seed/products/prod-03.png",
      locationName: "الجزائر الوسطى",
      isAvailable: true,
      rating: 4.8,
      trustScore: 90,
      isPremium: true,
      isVerified: true,
      listingType: "rental",
      sizeOptions: ["S", "M", "L"],
      colorOptions: [],
      category: { id: "cat_1", nameAr: "الأزياء الفاخرة", slug: "fashion" },
      vendor: { id: "v_1", nameAr: "بائع الأصالة", isVerified: true, rating: 4.9 },
      inWishlist: true,
    });
  });

  test("inWishlist=false لمنتج غير مُضاف — قائمة المفضلة مصدر الحقيقة الوحيد", () => {
    const out = toCatalogProduct(sampleRow(), ["prod_OTHER"]);
    expect(out.inWishlist).toBe(false);
  });

  test("category/vendor null (منتج بلا بائع) يظهران null لا انفجار", () => {
    const out = toCatalogProduct(
      sampleRow({ category: null, vendor: null })
    );
    expect(out.category).toBeNull();
    expect(out.vendor).toBeNull();
  });
});

describe("resolveMainImage — سلّم استرجاع الصورة (G2)", () => {
  test("primary_image يفوز إن وُجد", () => {
    expect(
      resolveMainImage("/images/main.png", '[{"url":"/images/alt.png","is_main":true}]')
    ).toBe("/images/main.png");
  });

  test("بلا primary → الصورة الموسومة is_main", () => {
    expect(
      resolveMainImage(null, '[{"url":"/images/a.png"},{"url":"/images/b.png","is_main":true}]')
    ).toBe("/images/b.png");
  });

  test("بلا primary ولا is_main → أول صورة", () => {
    expect(resolveMainImage(null, '[{"url":"/images/first.png"}]')).toBe(
      "/images/first.png"
    );
  });

  test("الكل غائب → null صادق (لا صورة افتراضية مزيفة)", () => {
    expect(resolveMainImage(null, "[]")).toBeNull();
    expect(resolveMainImage(null, "not-json")).toBeNull();
    expect(resolveMainImage(null, "")).toBeNull();
  });

  test("سجل تالف جزئياً في موقع is_main يُتجاوز إلى الصورة التالية الموسومة (لا انفجار)", () => {
    expect(
      resolveMainImage(null, '[{"id":2},{"url":"/images/ok.png","is_main":true}]')
    ).toBe("/images/ok.png");
  });

  test("العنصر الأول بلا url يُعامل كلا-صورة (السلوك الأصلي للكتالوج — null صادق)", () => {
    expect(resolveMainImage(null, '[{"id":2},{"url":"/images/ok.png"}]')).toBeNull();
  });
});
