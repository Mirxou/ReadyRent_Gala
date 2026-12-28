// ═══════════════════════════════════════════════════════════════
// J3 (Phase J) — مُصيّر المحتوى الغني الآمن خادمياً (SSR بلا DOM)
// صفحات /blog/[slug] و/cms/[slug] تُبنى على الخادم حيث لا يوجد
// DOM ولا DOMPurify (المكتبة تتطلب window) — فالنهج هنا أقسى وأبسط:
//
// «هَرِب أولاً ثم اسمح بالحد الأدنى» (escape-first, whitelist-unescape):
//   1) تهريب المحتوى كاملاً بخمسة محارف (escapeHtml — أداة F2 الوحيدة)
//      فكل وسومه ولصائقه تصير نصاً خاملاً لا يفسَّر إطلاقاً.
//   2) ثم فكّ التهريب حصراً عن الوسوم العارية المسموحة — بلا أي سمة:
//      نمط &lt;p&gt; → <p> فقط؛ أي سمة (onclick=، src=، href=، class=…)
//      تكسر مطابقة النمط فتبقى الوسم نصاً مرئياً خامل — لا حقن ممكن.
//   3) الروابط <a> الوحيدة ذات السمات: نمط صارم href="URL" بتهريب
//      مزدوج، مع تحقق بادئة آمنة (https:// | http:// | / | #) —
//      javascript: وdata: تُرفض فتبقى نصاً، وrel=target تُضاف حرفياً.
//
// الناتج لإدخال حقيقي (h2/h3/p كما في قاعدة المحتوى الفعلية) مطابق
// بصرياً لمُصيّر DOMPurify في cms-view — والانحراف الوحيد للوسوم
// غير المسموحة ظهورها نصاً بدل حذفها: آمن دائماً، مهما بلغ العدو.
// ═══════════════════════════════════════════════════════════════

import { escapeHtml } from "@/lib/escape-html";

/** كشف وجود وسوم HTML حقيقية (نفس كشف cms-view حرفياً). */
const HTML_TAG_RE =
  /<(?:p|br|hr|h[1-6]|div|span|ul|ol|li|a|img|table|thead|tbody|tr|th|td|blockquote|pre|code|strong|em|b|i|u|figure|figcaption)\b/i;

/** نزع أي <script>/<style> بصيغها كافة قبل أي معالجة (نفس طبقة cms-view). */
function stripScriptStyle(raw: string): string {
  return raw
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<script\b[^>]*\/?>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, "");
}

/**
 * الوسوم العارية المسموحة — اسم + إغلاق + إغلاق ذاتي فقط، بلا أي سمة.
 * (\s*\/? يسمح بالمسافات والشرطة الذاتية حصراً — أي = أو &quot; يكسر المطابقة.)
 */
const BARE_TAG_RE =
  /&lt;(\/?)(p|br|hr|h[1-6]|div|span|ul|ol|li|blockquote|pre|code|strong|em|b|i|u|figure|figcaption|table|thead|tbody|tr|th|td)(\s*\/?)&gt;/g;

/** روابط آمنة فقط: النمط الصارم للوسم <a href="URL"> بعد التهريب الكامل. */
const SAFE_A_RE = /&lt;a href=&quot;(.*?)&quot;\s*&gt;/g;
const SAFE_A_CLOSE_RE = /&lt;\/a&gt;/g;

/** بادئة URL الآمنة — javascript: وdata: وما شابه لا تعبر أبداً. */
function isSafeUrl(url: string): boolean {
  return /^(https?:\/\/|\/|#)/i.test(url);
}

/** تحويل محتوى الصفحة إلى HTML آمن للعرض الخادمي. */
export function renderRichContentServer(content: string): string {
  const raw = content.trim();
  if (!raw) return "";

  const stripped = stripScriptStyle(raw);

  // نص عادي → فقرات مع تهريب كامل (نفس فرع cms-view للنص الخالص)
  if (!HTML_TAG_RE.test(stripped)) {
    return stripped
      .split(/\n{2,}/)
      .map((para) => para.trim())
      .filter(Boolean)
      .map((para) => `<p>${escapeHtml(para).replace(/\n/g, "<br />")}</p>`)
      .join("");
  }

  // HTML فعلي → هَرِب كله أولاً، ثم فكّ الوسوم العارية المسموحة حصراً
  const escaped = escapeHtml(stripped);
  return escaped
    .replace(BARE_TAG_RE, "<$1$2$3>")
    .replace(SAFE_A_RE, (match, url: string) =>
      isSafeUrl(url)
        ? `<a href="${url}" target="_blank" rel="noopener noreferrer">`
        : match // رابط غير آمن — يبقى نصاً مرئياً خاملاً
    )
    .replace(SAFE_A_CLOSE_RE, "</a>");
}

/** نزع كل الوسوم إلى نص خام — لبناء أوصاف الوسوم من المحتوى الفعلي. */
export function stripTagsToPlainText(html: string): string {
  return stripScriptStyle(html)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** وصف تعريفي قصير من المحتوى الحقيقي (بلا اختلاق — بذرة وصفية صادقة). */
export function buildContentBrief(content: string | null | undefined, max = 160): string {
  const plain = stripTagsToPlainText(content ?? "");
  if (!plain) return "";
  return plain.length > max ? `${plain.slice(0, max - 1)}…` : plain;
}
