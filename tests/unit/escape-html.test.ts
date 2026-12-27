// ═══════════════════════════════════════════════════════════════
// F2 (Phase F) — اختبارات escapeHtml + قالب بريد إعادة التعيين
// خالصة، بلا DB ولا شبكة. العقود المثبتة:
//   • escapeHtml يحيّد كل المحارف الخمسة الخارقة لسياقات HTML
//     (نص، سمة مقتبسة) — حقن HTML المخزَّن عبر اسم منتج/بريد يُردّ.
//   • renderResetPasswordEmail يحمل الرابط في السمة href والنص،
//     يهرب القيم الديناميكية، ولا يسرّب الرمز خارج القالب.
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect } from "bun:test";
import { escapeHtml } from "@/lib/escape-html";
import { renderResetPasswordEmail } from "@/lib/email-outbox";

describe("escapeHtml — تهريب HTML المخزَّن (F2)", () => {
  test("الخمسة المحارف الخارقة تُهرَّب بالكيانات القياسية", () => {
    expect(escapeHtml('&<>"\'')).toBe("&amp;&lt;&gt;&quot;&#39;");
  });

  test("حقن سكربت عبر اسم منتج يُحيَّد كاملاً", () => {
    const payload = '<script>alert("xss")</script>';
    const out = escapeHtml(payload);
    expect(out).not.toContain("<script>");
    expect(out).not.toContain("</script>");
    expect(out).toContain("&lt;script&gt;");
  });

  test("كسر سمة href بعلامة اقتباس يُهرَّب (لا هروب من السمة)", () => {
    const payload = `" onmouseover="alert(1)`;
    const out = escapeHtml(payload);
    expect(out).toContain("&quot;");
    expect(out).not.toContain('" onmouseover');
  });

  test("أمبولsand والأمبولsand المتداخل لا يُهرَّب مرتين (لا double-escape للنص الخام)", () => {
    expect(escapeHtml("a & b")).toBe("a &amp; b");
    expect(escapeHtml("&&&")).toBe("&amp;&amp;&amp;");
  });

  test("نص سليم بلا محارف خطرة يعود كما هو (نصوص عربية وأرقام)", () => {
    expect(escapeHtml("مرحباً بالعالم 123")).toBe("مرحباً بالعالم 123");
    expect(escapeHtml("")).toBe("");
  });
});

describe("renderResetPasswordEmail — قالب بريد الاستعادة (F2)", () => {
  const url = "https://standardrent.dz/reset-password?token=abc123def456";

  test("الموضوع ثابت والرابط حاضر في السمة href وفي النص", () => {
    const { subject, html } = renderResetPasswordEmail({
      resetUrl: url,
      expiresInMinutes: 60,
    });
    expect(subject).toContain("إعادة تعيين كلمة المرور");
    expect(html).toContain(`href="${url}"`);
    expect(html).toContain(url);
    expect(html).toContain("60");
  });

  test("الرابط الذي يحمل محارف خاصة يُهرَّب في المخرج (لا كسر سمة)", () => {
    const { html } = renderResetPasswordEmail({
      resetUrl: "https://example.dz/reset?token=x&quote=\"style=x",
      expiresInMinutes: 60,
    });
    // سمة href تُغلق على النتيجة المهرَّبة — الاقتباس الخام المزروع لا يكسرها
    expect(html).not.toContain('token=x&quote="style=x');
    expect(html).toContain("&quot;");
  });

  test("القالب يغلف بمُغلّف renderEmailHtml (RTL + علامة المنصة)", () => {
    const { html } = renderResetPasswordEmail({
      resetUrl: url,
      expiresInMinutes: 60,
    });
    expect(html).toContain('dir="rtl"');
    expect(html).toContain("STANDARD");
  });

  test("القالب ينصّ على تجاهل الطلب غير المطلوب (نص الحماية)", () => {
    const { html } = renderResetPasswordEmail({
      resetUrl: url,
      expiresInMinutes: 60,
    });
    expect(html).toContain("إن لم تطلب");
  });
});
