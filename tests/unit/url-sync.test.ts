// ═══════════════════════════════════════════════════════════════
// G2 — اختبارات مساعدات مزامنة الرابط (src/lib/url-sync.ts)
// خالصة بلا DB/شبكة، بنافذة/تاريخ مزيّفين (bun test بيئة Node —
// الدوال محروسة بـ typeof window فالواجهة تُختبر بواجهة زائفة
// أدنيا حقيقية السلوك: URLSearchParams + history{push,replace}State).
// العقد المثبت:
//   • currentSearchParam يقرأ القيمة ويرجع null عند الغياب
//   • applySearchParams يضبط/يحذف مجموعة بارامترات بعملية واحدة
//     (push أو replace) ويحفظ بقية البارامترات كما هي
//   • null تعني الحذف لا القيمة النصية "null"
//   • بلا window (خادم) لا يحدث شيء ولا ينفجر (حارس typeof)
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect, beforeEach, afterAll } from "bun:test";
import { applySearchParams, currentSearchParam } from "@/lib/url-sync";

/** نافذة زائفة أدنياً — بحث متغيّر + عدّادات العمليات التاريخية. */
function fakeWindow(startSearch: string) {
  let search = startSearch.startsWith("?") ? startSearch : `?${startSearch}`;
  const ops: { mode: "push" | "replace"; url: string }[] = [];
  const window = {
    location: {
      get href() {
        return `https://standard.test/${search}`;
      },
      get search() {
        return search;
      },
    },
    history: {
      pushState: (_s: unknown, _t: string, url: string) => {
        ops.push({ mode: "push", url: String(url) });
        search = String(url).replace("https://standard.test/", "");
      },
      replaceState: (_s: unknown, _t: string, url: string) => {
        ops.push({ mode: "replace", url: String(url) });
        search = String(url).replace("https://standard.test/", "");
      },
    },
  };
  return { window, ops, href: () => `https://standard.test/${search}` };
}

const realWindow = (globalThis as Record<string, unknown>).window;

beforeEach(() => {
  delete (globalThis as Record<string, unknown>).window;
});

describe("currentSearchParam — قراءة بارامتر الرابط (G2)", () => {
  test("قيمة موجودة تُقرأ كما هي (id cuid)", () => {
    const { window } = fakeWindow("?product=cmy6dnn6u000dqix05anmuy1u");
    (globalThis as Record<string, unknown>).window = window;
    expect(currentSearchParam("product")).toBe("cmy6dnn6u000dqix05anmuy1u");
    expect(currentSearchParam("tab")).toBe(null);
  });

  test("قيمة عربية تُفكّ ترميزها (slug CMS)", () => {
    const { window } = fakeWindow("?tab=cms&slug=%D9%85%D9%86-%D9%86%D8%AD%D9%86");
    (globalThis as Record<string, unknown>).window = window;
    expect(currentSearchParam("slug")).toBe("من-نحن");
  });

  test("بارامتر فارغ القيمة = سلسلة فارغة (لا null خادعة)", () => {
    const { window } = fakeWindow("?tab=");
    (globalThis as Record<string, unknown>).window = window;
    expect(currentSearchParam("tab")).toBe("");
  });

  test("بلا window (رسم خادمي) → null بلا انفجار", () => {
    delete (globalThis as Record<string, unknown>).window;
    expect(currentSearchParam("tab")).toBe(null);
  });
});

describe("applySearchParams — الكتابة الموحدة للرابط (G2)", () => {
  test("ضبط بارامتر واحد بوضع push — إدخال تاريخي واحد يحمل القيمة", () => {
    const { window, ops, href } = fakeWindow("");
    (globalThis as Record<string, unknown>).window = window;
    applySearchParams({ tab: "bookings" }, "push");
    expect(ops).toHaveLength(1);
    expect(ops[0].mode).toBe("push");
    expect(ops[0].url).toBe("https://standard.test/?tab=bookings");
    expect(href()).toBe("https://standard.test/?tab=bookings");
  });

  test("ضبط مجموعة (tab+slug) بعملية واحدة — لا إدخالان متتاليان", () => {
    const { window, ops } = fakeWindow("");
    (globalThis as Record<string, unknown>).window = window;
    applySearchParams({ tab: "cms", slug: "about" }, "push");
    expect(ops).toHaveLength(1);
    expect(ops[0].url).toContain("tab=cms");
    expect(ops[0].url).toContain("slug=about");
  });

  test("البقاء على بقية البارامترات — ?product يُحفظ عند تبديل التبويب", () => {
    const { window, ops } = fakeWindow("?product=cmy6abc");
    (globalThis as Record<string, unknown>).window = window;
    applySearchParams({ tab: "bookings" }, "push");
    expect(ops[0].url).toContain("product=cmy6abc");
    expect(ops[0].url).toContain("tab=bookings");
  });

  test("null = حذف — إزالة ?product عند إغلاق الحوار (replace صامت)", () => {
    const { window, ops, href } = fakeWindow("?tab=catalog&product=p1");
    (globalThis as Record<string, unknown>).window = window;
    applySearchParams({ product: null }, "replace");
    expect(ops).toHaveLength(1);
    expect(ops[0].mode).toBe("replace");
    expect(href()).not.toContain("product=");
    expect(href()).toContain("tab=catalog"); // البقية كما هي
  });

  test("حذف متعدد (خروج: tab+slug معاً) — رابط نظيف بعملية واحدة", () => {
    const { window, ops, href } = fakeWindow("?tab=system&slug=faq&product=x");
    (globalThis as Record<string, unknown>).window = window;
    applySearchParams({ tab: null, slug: null }, "replace");
    expect(href()).toBe("https://standard.test/?product=x");
    expect(ops).toHaveLength(1);
  });

  test("بلا window — لا عملية تاريخية ولا انفجار (رسم خادمي)", () => {
    delete (globalThis as Record<string, unknown>).window;
    expect(() => applySearchParams({ tab: "bookings" }, "push")).not.toThrow();
  });
});

// إعادة النافذة الأصلية إن وُجدت (نظافة بيئة الاختبار)
afterAll(() => {
  if (realWindow !== undefined) {
    (globalThis as Record<string, unknown>).window = realWindow;
  }
});
