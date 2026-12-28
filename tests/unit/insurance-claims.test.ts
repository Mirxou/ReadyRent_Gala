// ═══════════════════════════════════════════════════════════════
// H — اختبارات وحدة مطالبات التأمين (خالصة، بالمللي ثانية، بلا DB)
// العقد الذي تثبته:
//   1) جدول الانتقالات: المال يتحرك عبر paid فقط من approved —
//      لا انتقالات مالٍ من حالات غير معتمدة ولا خروج من النهائيات.
//   2) الحالات النشطة/النهائية تقسمان CLAIM_STATUSES تقسيماً كاملاً
//      بلا تداخل (شرط بوابة CAS hasOpenClaim الصحيح).
//   3) computeClaimCap: أدنى حد يفوز (المطلوب/التغطية/الكراء)،
//      المدخلات غير الصالحة → 0، والناتج صحيح دائماً.
//   4) حارس المبلغ: دج صحيح موجب حصراً (نفس عقد postMoneyEvent).
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect } from "bun:test";
import {
  CLAIM_STATUSES,
  ACTIVE_CLAIM_STATUSES,
  TERMINAL_CLAIM_STATUSES,
  CLAIM_TRANSITIONS,
  CLAIM_STATUS_LABELS_AR,
  CLAIM_REASON_LABELS_AR,
  CLAIM_REASONS,
  canTransitionClaim,
  computeClaimCap,
  isPositiveIntegerAmount,
} from "@/lib/insurance/claims";

describe("CLAIM_TRANSITIONS — بنية دورة الحياة", () => {
  test("كل حالة معرّفة في جدول الانتقالات — لا حالة يتيمة", () => {
    for (const s of CLAIM_STATUSES) {
      expect(CLAIM_TRANSITIONS[s]).toBeDefined();
    }
  });

  test("submitted → under_review|rejected فقط — لا قفز للمال", () => {
    expect([...CLAIM_TRANSITIONS.submitted]).toEqual([
      "under_review",
      "rejected",
    ]);
  });

  test("under_review → approved|rejected", () => {
    expect([...CLAIM_TRANSITIONS.under_review]).toEqual([
      "approved",
      "rejected",
    ]);
  });

  test("approved → paid فقط — لحظة الحركة الوحيدة", () => {
    expect([...CLAIM_TRANSITIONS.approved]).toEqual(["paid"]);
  });

  test("النهائيات نهائية فعلاً — rejected/paid بلا مخرج", () => {
    expect([...CLAIM_TRANSITIONS.rejected]).toEqual([]);
    expect([...CLAIM_TRANSITIONS.paid]).toEqual([]);
  });
});

describe("canTransitionClaim — الحارس الخالص", () => {
  test("الانتقالات القانونية مقبولة", () => {
    expect(canTransitionClaim("submitted", "under_review")).toBe(true);
    expect(canTransitionClaim("submitted", "rejected")).toBe(true);
    expect(canTransitionClaim("under_review", "approved")).toBe(true);
    expect(canTransitionClaim("under_review", "rejected")).toBe(true);
    expect(canTransitionClaim("approved", "paid")).toBe(true);
  });

  test("قفزات المال الممنوعة مرفوضة", () => {
    expect(canTransitionClaim("submitted", "approved")).toBe(false);
    expect(canTransitionClaim("submitted", "paid")).toBe(false);
    expect(canTransitionClaim("under_review", "paid")).toBe(false);
    expect(canTransitionClaim("under_review", "under_review")).toBe(false);
    expect(canTransitionClaim("approved", "rejected")).toBe(false);
  });

  test("النهائيات لا تخرج منها بأي شكل", () => {
    for (const to of CLAIM_STATUSES) {
      expect(canTransitionClaim("rejected", to)).toBe(false);
      expect(canTransitionClaim("paid", to)).toBe(false);
    }
  });

  test("حالات مجهولة مرفوضة دائماً", () => {
    expect(canTransitionClaim("frozen", "paid")).toBe(false);
    expect(canTransitionClaim("paid", "frozen")).toBe(false);
    expect(canTransitionClaim("", "approved")).toBe(false);
  });
});

describe("ACTIVE/TERMINAL — تقسيم كامل بلا تداخل (شرط بوابة CAS)", () => {
  test("الاتحاد يغطي كل الحالات والتقاطع فارغ", () => {
    const all = new Set<string>(CLAIM_STATUSES);
    for (const s of [...ACTIVE_CLAIM_STATUSES, ...TERMINAL_CLAIM_STATUSES]) {
      expect(all.has(s)).toBe(true);
    }
    expect(ACTIVE_CLAIM_STATUSES.length + TERMINAL_CLAIM_STATUSES.length).toBe(
      CLAIM_STATUSES.length
    );
    for (const a of ACTIVE_CLAIM_STATUSES) {
      expect(
        (TERMINAL_CLAIM_STATUSES as readonly string[]).includes(a)
      ).toBe(false);
    }
  });

  test("النشطة هي submitted/under_review/approved تحديداً", () => {
    expect([...ACTIVE_CLAIM_STATUSES]).toEqual([
      "submitted",
      "under_review",
      "approved",
    ]);
    expect([...TERMINAL_CLAIM_STATUSES]).toEqual(["rejected", "paid"]);
  });
});

describe("التسميات العربية — اكتمال الخريطة", () => {
  test("لكل حالة تسمية عربية غير فارغة", () => {
    for (const s of CLAIM_STATUSES) {
      expect(CLAIM_STATUS_LABELS_AR[s].length).toBeGreaterThan(0);
    }
  });

  test("لكل سبب تسمية عربية غير فارغة", () => {
    for (const r of CLAIM_REASONS) {
      expect(CLAIM_REASON_LABELS_AR[r].length).toBeGreaterThan(0);
    }
  });
});

describe("isPositiveIntegerAmount — عقد المال الموحّد", () => {
  test("المبالغ الصحيحة الموجبة مقبولة", () => {
    expect(isPositiveIntegerAmount(1)).toBe(true);
    expect(isPositiveIntegerAmount(5000)).toBe(true);
    expect(isPositiveIntegerAmount(2_000_000_000)).toBe(true);
  });

  test("كل ما عداه مرفوض — صفر وسالب وكسري وغير رقمي", () => {
    expect(isPositiveIntegerAmount(0)).toBe(false);
    expect(isPositiveIntegerAmount(-100)).toBe(false);
    expect(isPositiveIntegerAmount(1.5)).toBe(false);
    expect(isPositiveIntegerAmount("5000")).toBe(false);
    expect(isPositiveIntegerAmount(null)).toBe(false);
    expect(isPositiveIntegerAmount(undefined)).toBe(false);
    expect(isPositiveIntegerAmount(NaN)).toBe(false);
    expect(isPositiveIntegerAmount(Infinity)).toBe(false);
    expect(isPositiveIntegerAmount({})).toBe(false);
  });
});

describe("computeClaimCap — سقف التغطية المثبت", () => {
  test("المطلوب هو السقف حين لا حدود أخرى", () => {
    expect(computeClaimCap(7000, null, null)).toBe(7000);
    expect(computeClaimCap(7000, undefined, undefined)).toBe(7000);
  });

  test("أدنى حد يفوز — التغطية ثم الكراء", () => {
    expect(computeClaimCap(10_000, 5_000, 20_000)).toBe(5_000);
    expect(computeClaimCap(10_000, 20_000, 4_000)).toBe(4_000);
    expect(computeClaimCap(3_000, 20_000, 9_000)).toBe(3_000);
    expect(computeClaimCap(10_000, 2_500, 3_000)).toBe(2_500);
  });

  test("حد غير موجب أو صفر يُهمَل (بلا حد)", () => {
    expect(computeClaimCap(7_000, 0, 20_000)).toBe(7_000);
    expect(computeClaimCap(7_000, -5_000, 20_000)).toBe(7_000);
    expect(computeClaimCap(7_000, 30_000, 0)).toBe(7_000);
    expect(computeClaimCap(7_000, 30_000, -1)).toBe(7_000);
  });

  test("مبلغ غير صالح → 0 (لا تغطية)", () => {
    expect(computeClaimCap(0, 5_000, 9_000)).toBe(0);
    expect(computeClaimCap(-3_000, 5_000, 9_000)).toBe(0);
    expect(computeClaimCap(1.5, 5_000, 9_000)).toBe(0);
    expect(computeClaimCap("9000", 5_000, 9_000)).toBe(0);
    expect(computeClaimCap(NaN, 5_000, 9_000)).toBe(0);
    expect(computeClaimCap(Infinity, 5_000, 9_000)).toBe(0);
    expect(computeClaimCap(null, 5_000, 9_000)).toBe(0);
  });

  test("الكسور تُقصّ للأدنى الصحيح (سلامة دفترية)", () => {
    expect(computeClaimCap(9_999.9, null, null)).toBe(0); // المطلوب نفسه غير صحيح
    expect(computeClaimCap(10_000, 4_999.5, 20_000)).toBe(4_999);
    expect(computeClaimCap(10_000, 20_000, 8_000.75)).toBe(8_000);
  });

  test("الناتج عدد صحيح موجب أو صفر حصراً", () => {
    for (const [c, m, t] of [
      [1, 1, 1],
      [500, 200, 100],
      [70_000, null, 15_000],
      [5, 0, 0],
      [-1, 10, 10],
    ] as const) {
      const cap = computeClaimCap(c, m, t);
      expect(Number.isInteger(cap)).toBe(true);
      expect(cap).toBeGreaterThanOrEqual(0);
    }
  });
});
