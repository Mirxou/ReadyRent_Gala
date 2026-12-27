// ═══════════════════════════════════════════════════════════════
// D4 — اختبارات وحدة حدود اليوم الجزائري (src/lib/date.ts)
// خالصة، بالمللي ثانية، بلا DB. العقد الذي تثبته:
//   • 23:30 UTC = الغد في Africa/Algiers (UTC+1) — الحد الليلي
//     الذي كان يهرب التجديدات/التأخيرات إلى يوم غرينتش.
//   • 22:30 UTC ما زال اليوم جزائرياً — لا قفزة مبكرة.
//   • التكوين مع shiftDate (أفق التجديد) صحيح تقويمياً.
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect } from "bun:test";
import { algiersTodayISO, algiersDayKey, shiftDate } from "@/lib/date";

describe("algiersTodayISO — حد اليوم بتقويم الجزائر", () => {
  test("UTC 23:30 = اليوم التالي في Africa/Algiers (UTC+1)", () => {
    // 10 يناير 23:30 UTC → 11 يناير 00:30 بتوقيت الجزائر
    expect(algiersTodayISO(new Date("2025-01-10T23:30:00Z"))).toBe("2025-01-11");
  });

  test("UTC 22:30 ما زال نفس اليوم الجزائري — لا قفزة مبكرة", () => {
    // 10 يناير 22:30 UTC → 10 يناير 23:30 بتوقيت الجزائر
    expect(algiersTodayISO(new Date("2025-01-10T22:30:00Z"))).toBe("2025-01-10");
  });

  test("UTC 00:30 = نفس اليوم الجزائري (01:30 محلياً)", () => {
    expect(algiersTodayISO(new Date("2025-01-10T00:30:00Z"))).toBe("2025-01-10");
  });

  test("ظهيرة UTC = نفس اليوم (الوسط النهاري مستقر)", () => {
    expect(algiersTodayISO(new Date("2025-06-15T12:00:00Z"))).toBe("2025-06-15");
  });

  test("حد آخر السنة: UTC 23:30 في 31 ديسمبر → السنة الجديدة جزائرياً", () => {
    expect(algiersTodayISO(new Date("2024-12-31T23:30:00Z"))).toBe("2025-01-01");
  });

  test("الصيغة YYYY-MM-DD دائماً (en-CA التقويمي)", () => {
    const out = algiersTodayISO(new Date("2025-03-05T10:00:00Z"));
    expect(out).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(out).toBe("2025-03-05");
  });

  test("اتساق مع algiersDayKey (نفس التقويم، طريقان)", () => {
    const moments = [
      new Date("2025-01-10T23:30:00Z"),
      new Date("2025-01-10T22:30:00Z"),
      new Date("2025-07-20T21:59:00Z"), // 22:59 جزائرياً
      new Date("2025-07-20T22:01:00Z"), // 23:01 جزائرياً — ما زال نفس اليوم
    ];
    for (const m of moments) {
      expect(algiersTodayISO(m)).toBe(algiersDayKey(m));
    }
  });

  test("الافتراضي new Date() يعيد تاريخ اليوم الصالح", () => {
    const out = algiersTodayISO();
    expect(out).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // وقابل للمقارنة نصياً مع اليوم الجزائري المحسوب الآن
    expect(out).toBe(algiersDayKey(new Date()));
  });

  test("تكوين أفق التجديد: algiersTodayISO + shiftDate (+3) بتقويم واحد", () => {
    // 23:30 UTC → اليوم الجزائري غداً → الأفق بعد 3 أيام تقويمية
    const now = new Date("2025-01-10T23:30:00Z");
    const horizon = shiftDate(algiersTodayISO(now), 3);
    expect(horizon).toBe("2025-01-14");
    // والسنة الكبيسة/نهاية الشهر لا تنكسر
    const leap = shiftDate(algiersTodayISO(new Date("2024-02-28T23:30:00Z")), 3);
    expect(leap).toBe("2024-03-03"); // اليوم الجزائري 02-29 → +3 = 03-03
  });
});
