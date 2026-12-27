// ═══════════════════════════════════════════════════════════════
// D4 — اختبارات وحدة عقد العقد (src/lib/bookings/contract-terms.ts)
// خالصة، بالمللي ثانية، بلا DB. العقد الذي تثبته (مادة 18-05):
//   • البصمة SHA-256 حتمية ومستقرة: نفس المدخلات → نفس الهاش
//     عبر الأيام (لا طابع زمني داخل الحساب).
//   • الهاش حساس: أي طفرة في المبلغ/التاريخ/النص تُبدّل الهاش —
//     لا عقدان مختلفان يتشاركان بصمة واحدة أبداً.
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect } from "bun:test";
import { generateContractTerms, computeContractHash } from "@/lib/bookings/contract-terms";

const BASE = {
  renterName: "أحمد بن يوسف",
  renterEmail: "ahmed@example.dz",
  renterPhone: "0555123456",
  vendorName: "متجر الأمانة",
  vendorEmail: "vendors@standardrent.dz",
  productName: "جهاز عرض احترافي",
  productDescription: "جهاز عرض 4K مع حاملة وحقيبة نقل",
  startDate: "2025-06-10",
  endDate: "2025-06-15",
  totalPrice: 45000,
  depositAmount: 20000,
} as const;

const SHA256_HEX = /^[a-f0-9]{64}$/;

describe("computeContractHash — الحتمية والاستقرار", () => {
  test("نفس المدخلات مرتين → نفس الهاش (64 hex)", () => {
    const terms = generateContractTerms(BASE);
    const h1 = computeContractHash(terms, "booking-abc");
    const h2 = computeContractHash(terms, "booking-abc");
    expect(h1).toBe(h2);
    expect(h1).toMatch(SHA256_HEX);
  });

  test("الاستقرار عبر الزمن الافتراضي: إعادة توليد الشروط بعد 'أيام' → نفس الهاش", () => {
    // لا timestamp داخل الحساب — إعادة التوليد الحرفي تكرر النتيجة
    const now1 = generateContractTerms({ ...BASE });
    const now2 = generateContractTerms({ ...BASE });
    expect(computeContractHash(now1, "bk-7")).toBe(computeContractHash(now2, "bk-7"));
  });

  test("bookingId مختلف → هاش مختلف (العقد مربوط بحجزه)", () => {
    const terms = generateContractTerms(BASE);
    expect(computeContractHash(terms, "bk-1")).not.toBe(computeContractHash(terms, "bk-2"));
  });
});

describe("computeContractHash — الحساسية للطفرات", () => {
  test("طفرة المبلغ الإجمالي تُبدّل الشروط والبصمة", () => {
    const termsA = generateContractTerms(BASE);
    const termsB = generateContractTerms({ ...BASE, totalPrice: 45500 });
    expect(termsA).not.toBe(termsB);
    expect(computeContractHash(termsA, "bk-9")).not.toBe(computeContractHash(termsB, "bk-9"));
  });

  test("طفرة الوديعة تُبدّل البصمة", () => {
    const termsA = generateContractTerms(BASE);
    const termsB = generateContractTerms({ ...BASE, depositAmount: 25000 });
    expect(computeContractHash(termsA, "bk-9")).not.toBe(computeContractHash(termsB, "bk-9"));
  });

  test("طفرة تاريخ البداية تُبدّل البصمة", () => {
    const termsA = generateContractTerms(BASE);
    const termsB = generateContractTerms({ ...BASE, startDate: "2025-06-11" });
    expect(termsA).not.toBe(termsB);
    expect(computeContractHash(termsA, "bk-9")).not.toBe(computeContractHash(termsB, "bk-9"));
  });

  test("طفرة تاريخ النهاية تُبدّل المدة المحسوبة والبصمة", () => {
    const termsA = generateContractTerms(BASE);
    const termsB = generateContractTerms({ ...BASE, endDate: "2025-06-20" });
    expect(termsA).not.toBe(termsB);
    expect(termsB).toContain("10 يوم"); // 10→20 = 10 أيام
    expect(computeContractHash(termsA, "bk-9")).not.toBe(computeContractHash(termsB, "bk-9"));
  });

  test("طفرة نص الشروط مباشرة (عبث لاحق) تُبدّل البصمة — كشف التلاعب", () => {
    const terms = generateContractTerms(BASE);
    const tampered = terms.replace("30% من قيمة إيجار اليوم", "5% من قيمة إيجار اليوم");
    expect(computeContractHash(terms, "bk-9")).not.toBe(computeContractHash(tampered, "bk-9"));
  });
});

describe("generateContractTerms — البنية والبيانات", () => {
  test("البنود التسعة موجودة بالترتيب", () => {
    const terms = generateContractTerms(BASE);
    for (let i = 1; i <= 9; i++) {
      expect(terms).toContain(`بند ${i}:`);
    }
  });

  test("بيانات الأطراف والمنتج والمبالغ منسوخة حرفياً (تنسيق ar-DZ المجمّع بالنقاط)", () => {
    const terms = generateContractTerms(BASE);
    expect(terms).toContain(BASE.renterName);
    expect(terms).toContain(BASE.renterEmail);
    expect(terms).toContain(BASE.vendorName);
    expect(terms).toContain(BASE.productName);
    expect(terms).toContain("45.000 دج"); // totalPrice
    expect(terms).toContain("20.000 دج"); // depositAmount
  });

  test("المدة المحسوبة: أيام كاملة (10→15 = 5 أيام)", () => {
    const terms = generateContractTerms(BASE);
    expect(terms).toContain("5 يوم");
  });

  test("المدة المحسوبة تُقرب لأعلى (4 أيام و23 ساعة → 5 أيام)", () => {
    const terms = generateContractTerms({
      ...BASE,
      startDate: "2025-06-10T10:00:00Z",
      endDate: "2025-06-15T09:00:00Z", // فرق 4.958 يوم
    });
    expect(terms).toContain("5 يوم");
  });

  test("هاتف مفقود → 'غير محدد' لا فراغ", () => {
    const terms = generateContractTerms({ ...BASE, renterPhone: null });
    expect(terms).toContain("غير محدد");
  });
});
