// ═══════════════════════════════════════════════════════════════
// Phase K — اختبارات صياغة الإحصاءات الحيّة (src/lib/platform-stats.ts)
// نقية بلا DB/شبكة. العقد المثبت (صدق بصري):
//   • satisfactionPctFromAvg: null/غير عدد → null، حصر 0-5، تقريب دوري
//   • shapePlatformStats: المنتجات والبائعون يظهران دائماً بأرقامهم
//     الحقيقية (الصفر حقيقة، ولا NaN يصل الواجهة)؛ المواقع عند وجودها
//     فقط؛ الرضا عند وجود تقييمات فقط ومحصور 0-100؛ الترتيب ثابت
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect } from "bun:test";
import {
  satisfactionPctFromAvg,
  shapePlatformStats,
  type PlatformStatsRaw,
} from "@/lib/platform-stats";

describe("satisfactionPctFromAvg — من متوسط التقييمات إلى نسبة", () => {
  test("قيم رقمية سليمة تُقرَّب دورياً", () => {
    expect(satisfactionPctFromAvg(5)).toBe(100);
    expect(satisfactionPctFromAvg(4.5)).toBe(90);
    expect(satisfactionPctFromAvg(4.66)).toBe(93);
    expect(satisfactionPctFromAvg(0)).toBe(0);
  });

  test("القيم خارج المدى تُحصر في 0-5 قبل النسبة", () => {
    expect(satisfactionPctFromAvg(6.2)).toBe(100);
    expect(satisfactionPctFromAvg(-1.5)).toBe(0);
  });

  test("غياب المتوسط أو قيمته غير العددية → null (لا نسبة مُختلقة)", () => {
    expect(satisfactionPctFromAvg(null)).toBeNull();
    expect(satisfactionPctFromAvg(undefined)).toBeNull();
    expect(satisfactionPctFromAvg(Number.NaN)).toBeNull();
    expect(satisfactionPctFromAvg(Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe("shapePlatformStats — قواعد العرضية الصادقة", () => {
  const raw: PlatformStatsRaw = {
    products: 12,
    vendors: 4,
    locations: 5,
    satisfactionPct: 93,
  };

  test("الترتيب ثابت: منتجات ← بائعون ← مواقع ← رضا", () => {
    const stats = shapePlatformStats(raw);
    expect(stats.map((s) => s.label)).toEqual([
      "منتج للكراء",
      "حرفي معتمد",
      "مواقع مغطاة",
      "رضا المستأجرين",
    ]);
    expect(stats.map((s) => s.value)).toEqual([12, 4, 5, 93]);
    expect(stats[3].suffix).toBe("%");
  });

  test("الأصفار تُعرض كما هي — لا رقم مُستبدل", () => {
    const stats = shapePlatformStats({ ...raw, products: 0, vendors: 0 });
    expect(stats[0]).toEqual({ value: 0, suffix: "", label: "منتج للكراء" });
    expect(stats[1]).toEqual({ value: 0, suffix: "", label: "حرفي معتمد" });
  });

  test("قيم غير سليمة في العدّادات تُطبَّع (سلبية/كسرية/NaN → 0)", () => {
    const stats = shapePlatformStats({
      ...raw,
      products: -3,
      vendors: 7.9,
      locations: Number.NaN,
    });
    expect(stats[0].value).toBe(0);
    expect(stats[1].value).toBe(7);
    // locations غير عددية → الصف يُحذف لا يُعرض
    expect(stats.map((s) => s.label)).toEqual([
      "منتج للكراء",
      "حرفي معتمد",
      "رضا المستأجرين",
    ]);
  });

  test("بلا تقييمات معتمدة → الرضا يُحذف لا يُعرض بنسبة ملفقة", () => {
    const stats = shapePlatformStats({ ...raw, satisfactionPct: null });
    expect(stats.map((s) => s.label)).toEqual([
      "منتج للكراء",
      "حرفي معتمد",
      "مواقع مغطاة",
    ]);
  });

  test("قيمة رضا خارج المدى تُحصر في 0-100", () => {
    const high = shapePlatformStats({ ...raw, satisfactionPct: 140 });
    const low = shapePlatformStats({ ...raw, satisfactionPct: -20 });
    expect(high.find((s) => s.label === "رضا المستأجرين")?.value).toBe(100);
    expect(low.find((s) => s.label === "رضا المستأجرين")?.value).toBe(0);
  });
});

describe("التكامل: متوسط حقيقي ← نسبة ← صف عرض", () => {
  test("متوسط 4.66 على 5 → صف 93٪ في الشريط", () => {
    const pct = satisfactionPctFromAvg(4.66);
    const stats = shapePlatformStats({
      products: 3,
      vendors: 2,
      locations: 1,
      satisfactionPct: pct,
    });
    expect(stats.find((s) => s.label === "رضا المستأجرين")).toEqual({
      value: 93,
      suffix: "%",
      label: "رضا المستأجرين",
    });
  });
});
