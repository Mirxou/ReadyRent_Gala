// ═══════════════════════════════════════════════════════════════
// J3 — اختبارات وحدة مُصيّر المحتوى الخادمي الآمن (خالصة، بلا DOM)
// العقد الذي تثبته:
//   1) المحتوى النصي يُهرب كاملاً — لا HTML خام يفسَّر أبداً.
//   2) الوسوم العارية المسموحة تُصيَّر؛ أي سمة تكسر المطابقة فتبقى
//      الوسم نصاً خامل — حقن السمات (onclick/onerror/src) مستحيل.
//   3) script/style تُنزَع قبل أي شيء، وjavascript: لا يفتح رابطاً.
//   4) الرابط الآمن يعمل مع rel="noopener noreferrer" إلزامياً.
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect } from "bun:test";
import {
  renderRichContentServer,
  stripTagsToPlainText,
  buildContentBrief,
} from "@/lib/cms-content";

describe("renderRichContentServer — النص العادي", () => {
  test("نص خالص يصير فقرات مهربة كاملة", () => {
    const out = renderRichContentServer("مرحباً بالعالم\n\nفقرة ثانية");
    expect(out).toBe(
      "<p>مرحباً بالعالم</p><p>فقرة ثانية</p>"
    );
  });

  test("محاولة حقن داخل النص الخالص تُنزَع بالكامل (نفس طبقة cms-view)", () => {
    const out = renderRichContentServer("<script>alert(1)</script>");
    expect(out).not.toContain("<script");
    expect(out).not.toContain("alert");
    // script كتلة كاملة تُنزَع — لا شيء يُصيَّر منها إطلاقاً
    expect(out).toBe("");
  });

  test("محتوى فارغ/فراغات → سلسلة فارغة", () => {
    expect(renderRichContentServer("")).toBe("");
    expect(renderRichContentServer("   \n  ")).toBe("");
  });
});

describe("renderRichContentServer — HTML المسموح", () => {
  test("الوسوم العارية القياسية (h2/p كما في المحتوى الفعلي) تُصيَّر", () => {
    const out = renderRichContentServer(
      "<h2>عنوان</h2><p>نص <strong>عريض</strong></p>"
    );
    expect(out).toBe("<h2>عنوان</h2><p>نص <strong>عريض</strong></p>");
  });

  test("br الذاتي <br /> يُصيَّر كما هو", () => {
    const out = renderRichContentServer("<p>سطر<br />ثانٍ</p>");
    expect(out).toBe("<p>سطر<br />ثانٍ</p>");
  });

  test("script/style تُنزَع قبل أي معالجة", () => {
    const out = renderRichContentServer(
      "<p>سليم</p><script>alert(1)</script><style>.x{}</style>"
    );
    expect(out).not.toContain("<script");
    expect(out).not.toContain("<style");
    expect(out).toContain("<p>سليم</p>");
  });
});

describe("renderRichContentServer — حقن السمات مستحيل", () => {
  test("onerror يبقى نصاً خامل — الوسم بسمة لا يطابق قائمة السماح", () => {
    const out = renderRichContentServer('<img src=x onerror="alert(1)">');
    expect(out).not.toContain("<img");
    expect(out).not.toContain("onerror=\"alert");
    // الوسم كله نص مهرب مرئي — خامل تماماً
    expect(out).toContain("&lt;img");
  });

  test("onclick على الوسم المسموح نفسه يكسر المطابقة فتبقى نصاً", () => {
    const out = renderRichContentServer('<p onclick="alert(1)">نص</p>');
    expect(out).not.toContain("<p onclick");
    expect(out).toContain("&lt;p onclick=&quot;alert(1)&quot;&gt;");
  });
});

describe("renderRichContentServer — الروابط", () => {
  test("رابط آمن https يعمل مع target/rel إلزاميين", () => {
    const out = renderRichContentServer(
      '<a href="https://example.com/x">الشرح</a>'
    );
    expect(out).toBe(
      '<a href="https://example.com/x" target="_blank" rel="noopener noreferrer">الشرح</a>'
    );
  });

  test("رابط داخلي / ورابط مرجع # مقبولان", () => {
    const out = renderRichContentServer('<a href="/about">داخلي</a>');
    expect(out).toContain('<a href="/about" target="_blank" rel="noopener noreferrer">');
    const out2 = renderRichContentServer('<a href="#faq">مرجع</a>');
    expect(out2).toContain('<a href="#faq" target="_blank" rel="noopener noreferrer">');
  });

  test("javascript: يُرفض — يبقى نصاً خامل بلا وسم مفتوح", () => {
    const out = renderRichContentServer(
      '<a href="javascript:alert(1)">اضغط</a>'
    );
    expect(out).not.toContain("<a href=");
    expect(out).toContain("&lt;a href=");
  });

  test("data: يُرفض بالمثل", () => {
    const out = renderRichContentServer('<a href="data:text/html,x">y</a>');
    expect(out).not.toContain("<a href=");
  });
});

describe("stripTagsToPlainText / buildContentBrief — أوصاف صادقة", () => {
  test("نزع الوسوم إلى نص خام مفرد", () => {
    expect(stripTagsToPlainText("<h2>أ</h2><p>ب  ج</p>")).toBe("أ ب ج");
  });

  test("المقتطف القصير ينزع الوسوم ويقص عند 160 بعلامة الحذف", () => {
    const long = "<p>" + "م".repeat(300) + "</p>";
    const brief = buildContentBrief(long);
    expect(brief.length).toBe(160);
    expect(brief.endsWith("…")).toBe(true);
  });

  test("محتوى فارغ → سلسلة فارغة", () => {
    expect(buildContentBrief(null)).toBe("");
    expect(buildContentBrief("")).toBe("");
  });
});
