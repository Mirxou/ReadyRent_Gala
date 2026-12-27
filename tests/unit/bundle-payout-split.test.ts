// ═══════════════════════════════════════════════════════════════
// E1 — اختبارات توزيع صافي مال الباقة (src/lib/bundles/payout-split.ts)
// خالصة، بالمللي ثانية، بلا DB. العقود التي تثبتها:
//   • المجموع الحرفي: vendorShares + vendorlessAmount === net دائماً —
//     لا دج زائد ولا ناقص (عقد الفاحص المالي).
//   • النسبة بسعر اليوم (الأيام تتلاشى)، الكسور floor والباقي دج-بـدج
//     للحصص الأكبر أولاً بترتيب حتمي.
//   • البائع المكرر عبر بنود متعددة يُجمَّع في حصة واحدة.
//   • المنتجات بلا بائع → المنصة (bundle_vendorless)، وأساس صفر →
//     كل الصافي للمنصة بلا قسمة على صفر.
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect } from "bun:test";
import {
  splitBundleNet,
  type BundleShareItem,
} from "@/lib/bundles/payout-split";

const items = (entries: Array<[string | null, number]>): BundleShareItem[] =>
  entries.map(([vendorId, pricePerDay]) => ({ vendorId, pricePerDay }));

describe("splitBundleNet — عقد التطابق الحرفي", () => {
  test("مجموع الحصص === الصافي حرفياً (حالة كسور صعبة)", () => {
    const net = 10_001;
    const out = splitBundleNet(
      net,
      items([
        ["v1", 333],
        ["v2", 666],
        ["v3", 999],
      ])
    );
    const sum = out.vendorShares.reduce((a, s) => a + s.amount, 0) + out.vendorlessAmount;
    expect(sum).toBe(net);
    expect(out.vendorlessAmount).toBe(0);
  });

  test("النسبة الدقيقة بلا كسور: 1000 على أساس 300/700", () => {
    const out = splitBundleNet(
      1000,
      items([
        ["v1", 300],
        ["v2", 700],
      ])
    );
    expect(out.vendorShares).toEqual([
      { vendorId: "v2", amount: 700 },
      { vendorId: "v1", amount: 300 },
    ]);
  });

  test("الباقي دج-بـدج للحصص الأكبر أولاً — ترتيب حتمي", () => {
    // 10 على ثلاث متساويات: floors 3+3+3=9، الباقي 1 → الأكبر أولاً (تعادل → ورود)
    const out = splitBundleNet(
      10,
      items([
        ["a", 1],
        ["b", 1],
        ["c", 1],
      ])
    );
    expect(out.vendorShares.map((s) => s.amount)).toEqual([4, 3, 3]);
    const sum = out.vendorShares.reduce((a, s) => a + s.amount, 0);
    expect(sum).toBe(10);
  });

  test("البائع المكرر عبر بنود متعددة يُجمَّع في حصة واحدة", () => {
    const out = splitBundleNet(
      1000,
      items([
        ["v1", 500],
        ["v2", 250],
        ["v1", 250], // نفس البائع مجدداً — تجميع 750
      ])
    );
    expect(out.vendorShares).toEqual([
      { vendorId: "v1", amount: 750 },
      { vendorId: "v2", amount: 250 },
    ]);
    expect(out.vendorShares.length).toBe(2);
  });

  test("المنتجات بلا بائع → vendorlessAmount (حصة المنصة)", () => {
    const out = splitBundleNet(
      1000,
      items([
        ["v1", 500],
        [null, 500],
      ])
    );
    const sum = out.vendorShares.reduce((a, s) => a + s.amount, 0);
    expect(out.vendorShares).toEqual([{ vendorId: "v1", amount: 500 }]);
    expect(out.vendorlessAmount).toBe(500);
    expect(sum + out.vendorlessAmount).toBe(1000);
  });

  test("أساس منعدم (كل الأسعار صفر) → كل الصافي للمنصة بلا قسمة على صفر", () => {
    const out = splitBundleNet(
      777,
      items([
        ["v1", 0],
        [null, 0],
      ])
    );
    expect(out.vendorShares).toEqual([]);
    expect(out.vendorlessAmount).toBe(777);
  });

  test("خصائص عشوائية حتمية: التطابق يصمد على 500 حالة مركّبة", () => {
    // مولّد مضاعفة خطي (LCG) — حتمي بين التشغيلات
    let seed = 42;
    const rand = (mod: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % mod;
    };
    for (let i = 0; i < 500; i++) {
      const net = 1 + rand(500_000);
      const n = 1 + rand(6);
      const entries: Array<[string | null, number]> = [];
      for (let j = 0; j < n; j++) {
        entries.push([rand(4) === 0 ? null : `v${rand(3)}`, 1 + rand(10_000)]);
      }
      const out = splitBundleNet(net, items(entries));
      const sum =
        out.vendorShares.reduce((a, s) => a + s.amount, 0) + out.vendorlessAmount;
      if (sum !== net) {
        throw new Error(`case ${i}: net=${net} entries=${JSON.stringify(entries)} sum=${sum}`);
      }
    }
  });

  test("المدخلات الفاسدة تُرمى — لا صمت", () => {
    expect(() => splitBundleNet(0, items([["v", 1]]))).toThrow(
      "BUNDLE_SPLIT_INVALID_NET"
    );
    expect(() => splitBundleNet(-5, items([["v", 1]]))).toThrow(
      "BUNDLE_SPLIT_INVALID_NET"
    );
    expect(() => splitBundleNet(10.5, items([["v", 1]]))).toThrow(
      "BUNDLE_SPLIT_INVALID_NET"
    );
    expect(() => splitBundleNet(100, [])).toThrow("BUNDLE_SPLIT_NO_ITEMS");
  });
});
