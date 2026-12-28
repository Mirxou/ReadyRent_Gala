import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FileText, ShieldCheck } from "lucide-react";
import { db } from "@/lib/db";
import { siteUrl } from "@/lib/site-url";
import { renderRichContentServer, buildContentBrief } from "@/lib/cms-content";

// ═══════════════════════════════════════════════════════════════
// J3 — صفحة المحتوى الخادمية /cms/[slug]
// CMSPage يُعرَّف بـslug فريد (about/terms/privacy/faq…) — فهو عنوان
// المسار، وتحلّ محل /?tab=cms&slug= في الوسوم الخارجية. نفس عقد
// العرض في cms-view: محتوى مختلط (نص عادي بفقرات أو HTML) يُصيَّر
// آمناً خادمياً (escape-first ثم قائمة سماح صارمة — لا HTML خام غير
// مهرب أبداً). غير موجود/غير منشور → notFound() بلا وسم robots خادع.
// ═══════════════════════════════════════════════════════════════

interface PageProps {
  params: Promise<{ slug: string }>;
}

async function loadPage(slug: string) {
  if (!slug || slug.length > 200) return null;
  const page = await db.cMSPage.findUnique({ where: { slug } });
  // غير المنشورة ليست صفحة عامة — notFound صادق
  return page && page.status === "published" ? page : null;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const page = await loadPage(slug);
  if (!page) {
    return {
      title: "الصفحة غير موجودة | STANDARD",
      robots: { index: false, follow: false },
    };
  }

  const base = await siteUrl();
  const title = `${page.title} | STANDARD`;
  const description =
    buildContentBrief(page.content) ||
    "صفحة من منصة STANDARD — هنا الأصول بضمان رقمي.";

  return {
    metadataBase: base,
    title,
    description,
    alternates: { canonical: `/cms/${page.slug}` },
    openGraph: {
      type: "website",
      siteName: "STANDARD",
      locale: "ar_DZ",
      title,
      description,
    },
    twitter: {
      card: "summary",
      title,
      description,
    },
  };
}

export default async function CmsPage({ params }: PageProps) {
  const { slug } = await params;
  const page = await loadPage(slug);
  if (!page) notFound();

  const html = renderRichContentServer(page.content ?? "");

  return (
    <main className="flex min-h-screen flex-col bg-sovereign-black text-white">
      {/* ── رأس مصغر ─────────────────────────────────────────── */}
      <header className="border-b border-white/5">
        <div className="mx-auto flex h-16 max-w-3xl items-center px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-3" aria-label="الصفحة الرئيسية STANDARD">
            <div className="flex h-9 w-9 items-center justify-center rounded-full border border-sovereign-gold/30 bg-sovereign-gold/10">
              <ShieldCheck className="h-4 w-4 text-sovereign-gold" />
            </div>
            <div className="text-right leading-tight">
              <div className="text-sm font-black tracking-tight text-sovereign-gold">
                STANDARD
              </div>
              <div className="text-[9px] font-bold uppercase tracking-[0.25em] text-white/35">
                هنا الأصول بضمان رقمي
              </div>
            </div>
          </Link>
        </div>
      </header>

      {/* ── الصفحة ───────────────────────────────────────────── */}
      <section className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6">
        <div className="flex flex-col gap-5">
          <header className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10">
              <FileText className="h-5 w-5 text-sovereign-gold" />
            </div>
            <h1 className="text-2xl font-black tracking-tight md:text-3xl">
              {page.title}
            </h1>
          </header>

          <div className="overflow-hidden rounded-[32px] border border-white/10 bg-sovereign-obsidian/70 backdrop-blur-xl">
            {/* المحتوى المصيَّر آمناً خادمياً — نفس بنية typography في cms-view */}
            <div
              dir="rtl"
              className={`
                text-right leading-loose
                [&_h1]:mb-4 [&_h1]:text-2xl [&_h1]:font-black [&_h1]:text-white
                [&_h2]:mb-3 [&_h2]:text-xl [&_h2]:font-black [&_h2]:text-white
                [&_h3]:mb-2 [&_h3]:text-lg [&_h3]:font-black [&_h3]:text-white
                [&_p]:text-sm [&_p]:leading-loose [&_p]:text-white/60
                [&_a]:font-bold [&_a]:text-sovereign-gold [&_a]:underline
                [&_ul]:list-disc [&_ul]:pe-6
                [&_ol]:list-decimal [&_ol]:pe-6
                [&_li]:text-sm [&_li]:text-white/60
                [&_img]:mx-auto [&_img]:rounded-2xl
              `}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          </div>

          <p className="text-[11px] font-bold text-white/30">
            آخر تحديث:{" "}
            {new Date(page.updatedAt).toLocaleDateString("ar-DZ", {
              year: "numeric",
              month: "long",
              day: "numeric",
            })}
          </p>

          {/* CTA — العودة إلى التطبيق التفاعلي */}
          <Link
            href="/"
            className="mt-2 flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-sovereign-gold px-6 text-sm font-black text-sovereign-black transition hover:brightness-110"
          >
            <ShieldCheck className="h-4 w-4" />
            تصفّح STANDARD — الأصول بضمان رقمي
          </Link>
        </div>
      </section>

      {/* ── تذييل ─────────────────────────────────────────────── */}
      <footer className="mt-auto border-t border-white/5 py-6">
        <p className="px-4 text-center text-[11px] font-bold tracking-wider text-white/35">
          STANDARD — هنا الأصول بضمان رقمي · كراء + بيع © 2025
        </p>
      </footer>
    </main>
  );
}
