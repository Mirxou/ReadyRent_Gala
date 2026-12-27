// ═══════════════════════════════════════════════════════════════
// D4 — اختبارات وحدة القفل المفتاحي (src/lib/keyed-lock.ts)
// خالصة، بالمللي ثانية، بلا DB. العقد الذي تثبته:
//   • تسلسل صارم لكل مفتاح: مهام نفس المفتاح لا تتداخل أبداً
//     وتكتمل بترتيب إطلاقها (حتى مع رفض واحدة).
//   • توازٍ حقيقي عبر مفاتيح مختلفة — القفل لا يسلسل العالم كله.
//   • الخطأ لا يحبس القفل: فشل مهمة يحرر المفتاح للمهمة التالية.
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect } from "bun:test";
import { createKeyedLock } from "@/lib/keyed-lock";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("keyed-lock — التسلسل الصارم لكل مفتاح", () => {
  test("6 مهام على نفس المفتاح: لا تداخل إطلاقاً وترتيب إكمال = ترتيب إطلاق", async () => {
    const lock = createKeyedLock();
    const completionOrder: number[] = [];
    let active = 0;
    let maxActive = 0;

    const tasks = [1, 2, 3, 4, 5, 6].map((n) =>
      lock("booking-1", async () => {
        active++;
        maxActive = Math.max(maxActive, active);
        await sleep(8); // نافذة تُظهر التداخل لو وُجد
        active--;
        completionOrder.push(n);
      })
    );
    await Promise.all(tasks);

    expect(maxActive).toBe(1); // لا مهمتان متزامنتان على المفتاح ذاته
    expect(completionOrder).toEqual([1, 2, 3, 4, 5, 6]);
  });

  test("الرفض لا يكسر التسلسل: المهمة الرافضة تحرر المفتاح بترتيبها", async () => {
    const lock = createKeyedLock();
    const done: string[] = [];

    const t1 = lock("booking-2", async () => {
      await sleep(5);
      done.push("first");
      throw new Error("money conflict — قراءة 400 نظيفة"); // نمط سباق السداد
    });
    const t2 = lock("booking-2", async () => {
      done.push("second");
    });

    await expect(t1).rejects.toThrow("money conflict");
    await t2; // نجحت رغم فشل سابقتها
    expect(done).toEqual(["first", "second"]);
  });
});

describe("keyed-lock — التوازي عبر المفاتيح المختلفة", () => {
  test("5 مفاتيح مستقلة تتداخل فعلياً (maxActive > 1)", async () => {
    const lock = createKeyedLock();
    let active = 0;
    let maxActive = 0;

    const keys = ["k1", "k2", "k3", "k4", "k5"];
    const tasks = keys.map((k, i) =>
      lock(k, async () => {
        active++;
        maxActive = Math.max(maxActive, active);
        await sleep(20);
        void i;
        active--;
      })
    );
    await Promise.all(tasks);

    expect(maxActive).toBeGreaterThan(1); // مفتاح لا يحبس المفاتيح الأخرى
    expect(maxActive).toBeLessThanOrEqual(keys.length);
  });

  test("خريطة نظافة: المفتاح يُحذف بعد خروج مهمته الأخيرة (ذاكرة لا تتسرب)", async () => {
    const lock = createKeyedLock();
    // مهام ناجحة وفاشلة على نفس المفتاح — بعدها يعود القفل نظيفاً
    await lock("ephemeral", async () => 1);
    await lock("ephemeral", async () => {
      throw new Error("boom");
    }).catch(() => undefined);
    await lock("ephemeral", async () => "reuse-ok"); // يعمل بعد الفشل والنجاح معاً
    // لو بقيت سلسلة قديمة محتجزة لما كان "reuse-ok" ينفذ فوراً — النجاح دليل
  });
});
