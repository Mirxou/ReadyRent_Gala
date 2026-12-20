"use client";

import React, { useCallback, useEffect, useState } from "react";
import DOMPurify from "dompurify";
import { AlertCircle, FileText, RefreshCw } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { GlassPanel } from "@/shared/components/sovereign/glass-panel";
import { cn } from "@/lib/utils";

/**
 * عرض صفحة محتوى CMS (منقول من _legacy_app/pages/[slug]/page.tsx).
 * المحتوى المخزّن مختلط: صفحات (about/terms/privacy) نص عادي بفقرات،
 * وصفحة faq بـHTML — لذا يُكشف الشكل ويُعالج كل فرع على حدة:
 *   • HTML  → تعقيم DOMPurify بقائمة السماح القديمة (بعد نزع <script>/<style>).
 *   • نص عادي → تهريب كامل ثم فقرات <p>.
 * الجلب يتم بعد التركيب (كما في guides-view) فالتعقيم يجري في المتصفح فقط.
 */

interface CmsPageData {
  id: string;
  title: string;
  slug: string;
  content: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

/** إعدادات التعقيم — نفس قائمة النسخة القديمة */
const PURIFY_CONFIG = {
  ALLOWED_TAGS: [
    "p", "br", "strong", "em", "b", "i", "u",
    "h1", "h2", "h3", "h4", "h5", "h6",
    "ul", "ol", "li", "a", "blockquote", "code", "pre",
    "span", "div", "img", "figure", "figcaption",
    "table", "thead", "tbody", "tr", "th", "td", "hr",
  ],
  ALLOWED_ATTR: [
    "href", "src", "alt", "title", "class", "id",
    "target", "rel", "width", "height", "loading",
  ],
  ALLOW_DATA_ATTR: false,
  FORBID_TAGS: ["script", "style", "iframe", "object", "embed", "form", "input"],
  FORBID_ATTR: [
    "onerror", "onload", "onclick", "onmouseover", "onfocus", "onblur",
  ],
};

/** كشف وجود وسوم HTML حقيقية (يفرّق المحتوى النصي عن HTML) */
const HTML_TAG_RE =
  /<(?:p|br|hr|h[1-6]|div|span|ul|ol|li|a|img|table|thead|tbody|tr|th|td|blockquote|pre|code|strong|em|b|i|u|figure|figcaption)\b/i;

/** تركيب rel="noopener noreferrer" على كل <a target="_blank"> (منع tabnabbing) */
let domPurifyHooksInstalled = false;
function installDomPurifyHooks(): void {
  if (domPurifyHooksInstalled) return;
  domPurifyHooksInstalled = true;
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node.tagName === "A" && node.getAttribute("target") === "_blank") {
      node.setAttribute("rel", "noopener noreferrer");
    }
  });
}
if (typeof window !== "undefined") installDomPurifyHooks();

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** تحويل محتوى الصفحة إلى HTML آمن للعرض. */
function renderCmsContent(content: string): string {
  const raw = content.trim();
  if (!raw) return "";

  // طبقة أمان أولى: نزع أي <script>/<style> بصيغها كافة قبل أي معالجة
  const stripped = raw
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<script\b[^>]*\/?>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, "");

  // HTML فعلي → تعقيم DOMPurify
  if (HTML_TAG_RE.test(stripped)) {
    return DOMPurify.sanitize(stripped, PURIFY_CONFIG);
  }

  // نص عادي → فقرات مع تهريب كامل للمحارف (محتوى about/terms/privacy)
  return stripped
    .split(/\n{2,}/)
    .map((para) => para.trim())
    .filter(Boolean)
    .map((para) => `<p>${escapeHtml(para).replace(/\n/g, "<br />")}</p>`)
    .join("");
}

const TITLE_GRADIENT: React.CSSProperties = {
  background: "linear-gradient(to right, #C5A059, #D4AF37, #E8C547)",
  WebkitBackgroundClip: "text",
  WebkitTextFillColor: "transparent",
  backgroundClip: "text",
};

/** عرض صفحة محتوى حسب الـslug — جلب + هيكل + تعقيم + حالات التحميل/الخطأ. */
export function CmsPageView({ slug }: { slug: string }) {
  const [page, setPage] = useState<CmsPageData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchPage = useCallback(() => {
    fetch(`/api/cms/pages/${encodeURIComponent(slug)}`)
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as {
          page?: CmsPageData;
          error?: string;
        } | null;
        if (!res.ok || !json?.page) {
          throw new Error(json?.error ?? "الصفحة غير موجودة");
        }
        setError(null);
        setPage(json.page);
      })
      .catch((e: unknown) =>
        setError(
          e instanceof Error && e.message
            ? e.message
            : "تعذّر تحميل الصفحة — حاول لاحقاً"
        )
      )
      .finally(() => setLoading(false));
  }, [slug]);

  useEffect(fetchPage, [fetchPage]);

  // إعادة المحاولة اليدوية: حالة التحميل تُضبط داخل معالج حدث (ليس داخل تأثير)
  const retry = useCallback(() => {
    setLoading(true);
    fetchPage();
  }, [fetchPage]);

  const html = page ? renderCmsContent(page.content) : "";

  if (loading) {
    return (
      <section aria-label="تحميل صفحة المحتوى" className="w-full max-w-4xl space-y-6">
        <Skeleton className="h-12 w-72 rounded-2xl bg-white/5" />
        <Skeleton className="h-44 w-full rounded-[32px] bg-white/5" />
        <Skeleton className="h-44 w-full rounded-[32px] bg-white/5" />
      </section>
    );
  }

  if (error) {
    return (
      <section aria-label="خطأ في تحميل الصفحة" className="w-full max-w-4xl space-y-4">
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{error}</p>
        </div>
        <SovereignButton variant="secondary" size="sm" onClick={retry}>
          <RefreshCw className="h-4 w-4" />
          إعادة المحاولة
        </SovereignButton>
      </section>
    );
  }

  if (!page) return null;

  return (
    <section aria-label={page.title} className="w-full max-w-4xl space-y-5">
      <header className="flex items-center gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10">
          <FileText className="h-5 w-5 text-sovereign-gold" />
        </div>
        <h1
          className="text-2xl font-black tracking-tight md:text-3xl"
          style={TITLE_GRADIENT}
        >
          {page.title}
        </h1>
      </header>

      <GlassPanel variant="obsidian" className="!rounded-[32px]">
        <div
          dir="rtl"
          className={cn(
            "text-right leading-loose",
            "[&_h1]:mb-4 [&_h1]:text-2xl [&_h1]:font-black [&_h1]:text-white",
            "[&_h2]:mb-3 [&_h2]:text-xl [&_h2]:font-black [&_h2]:text-white",
            "[&_h3]:mb-2 [&_h3]:text-lg [&_h3]:font-black [&_h3]:text-white",
            "[&_p]:text-sm [&_p]:leading-loose [&_p]:text-white/60",
            "[&_a]:font-bold [&_a]:text-sovereign-gold [&_a]:underline",
            "[&_ul]:list-disc [&_ul]:pe-6",
            "[&_ol]:list-decimal [&_ol]:pe-6",
            "[&_li]:text-sm [&_li]:text-white/60",
            "[&_img]:mx-auto [&_img]:rounded-2xl"
          )}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </GlassPanel>

      <p className="text-[11px] font-bold text-white/30">
        آخر تحديث:{" "}
        {new Date(page.updatedAt).toLocaleDateString("ar", {
          year: "numeric",
          month: "long",
          day: "numeric",
        })}
      </p>
    </section>
  );
}
