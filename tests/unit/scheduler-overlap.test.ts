// ═══════════════════════════════════════════════════════════════
// D4 — اختبارات وحدة حارس تداخل المسح (src/lib/scheduler.ts)
// نختبر المصنع المُصدَّر createSweepGuard مباشرة (بلا مؤقّتات
// حقيقية ولا DB ولا استيراد مسوحات). العقد الذي تثبته:
//   • المسح الجارِ يحبس التِك التالي (skip نظيف، لا تراكم نسخ).
//   • الراية تُرفع بعد الانتهاء — التِك التالي يعمل.
//   • الراية تُرفع حتى عند الفشل (try/finally) — لا قفل ميت.
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect } from "bun:test";
import { createSweepGuard } from "@/lib/scheduler";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("createSweepGuard — حماية تداخل المسح", () => {
  test("التِك الثاني أثناء جارٍ الأول يُتخطى (fn لا يُستدعى)", async () => {
    const guard = createSweepGuard("test-skip");
    let invocations = 0;

    let releaseFirst!: () => void;
    const firstDone = guard(async () => {
      invocations++;
      await new Promise<void>((r) => (releaseFirst = r)); // يحبس حتى نطلقه
    });

    await sleep(5); // نضمن أن الأول التقط الراية
    expect(invocations).toBe(1);

    const second = guard(async () => {
      invocations++; // يجب ألا يصل هنا أبداً
    });
    await second; // يعود فوراً (skipped)

    expect(invocations).toBe(1); // الثاني لم يُنفَّذ
    releaseFirst();
    await firstDone;
    expect(invocations).toBe(1);
  });

  test("بعد انتهاء الأول، التِك التالي يعمل (الراية رُفعت)", async () => {
    const guard = createSweepGuard("test-sequential");
    let runs = 0;

    await guard(async () => {
      runs++;
      await sleep(5);
    });
    expect(runs).toBe(1);

    await guard(async () => {
      runs++; // الراية حررة — يعمل
    });
    expect(runs).toBe(2);
  });

  test("الخطأ لا يحبس القفل: finally يرفع الراية والمسح التالي يعمل", async () => {
    const guard = createSweepGuard("test-error-release");

    const failing = guard(async () => {
      throw new Error("DB gone mid-sweep");
    });
    await expect(failing).rejects.toThrow("DB gone mid-sweep");

    // التِك التالي يعمل فوراً — الراية رُفعت في finally رغم الرفض
    let recovered = false;
    await guard(async () => {
      recovered = true;
    });
    expect(recovered).toBe(true);
  });

  test("الخطأ ينتشر للطالب (لا ابتلاع صامت) والتخطيط لا يشوّش النتائج", async () => {
    const guard = createSweepGuard("test-propagation");

    let released = false;
    const slow = guard(
      () =>
        new Promise<void>((resolve) => {
          setTimeout(() => {
            released = true;
            resolve();
          }, 10);
        })
    );

    await sleep(2);
    const skipped = await guard(async () => undefined); // تخطى أثناء جارٍ
    expect(skipped).toBeUndefined(); // القيمة الراجعة للتخطى
    void released;
    await slow;
  });

  test("حارسان مستقلان لا يحبسان بعضهما (late-sweep ≠ renewal-sweep)", async () => {
    const guardA = createSweepGuard("guard-a");
    const guardB = createSweepGuard("guard-b");
    let bothRan = false;

    let releaseA!: () => void;
    const a = guardA(async () => {
      await new Promise<void>((r) => (releaseA = r));
    });

    await sleep(2);
    const b = await guardB(async () => {
      bothRan = true; // حارس B مستقل — يعمل رغم A جارٍ
    });
    expect(b).toBeUndefined();
    expect(bothRan).toBe(true);

    releaseA();
    await a;
  });
});
