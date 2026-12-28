import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BookOpen, Clock, Newspaper, ShieldCheck, User } from "lucide-react";
import { db } from "@/lib/db";
import { siteUrl } from "@/lib/site-url";
import { renderRichContentServer, buildContentBrief } from "@/lib/cms-content";

// ═══════════════════════════════════════════════════════════════
// J3 — صفحة المقال الخادمية /blog/[slug]
// BlogPost يُعرَّف بـslug فريد — فهو عنوان المسار (لا id).
// وجهة الوسوم الحقيقية: <title> وdescription (من excerpt أو المحتوى
// الفعلي) وog:image وcanonical تُبنى من Prisma عند كل طلب — الجسم:
// مقال عربي RTL بتصيير آمن (escape-first ثم قائمة سماح صارمة — لا
// HTML خام غير مهرب أبداً) + CTA يعود إلى تبويب المجلة /?tab=blog.
// غير موجود/غير منشور → notFound() بلا وسم robots خادع (نمط G3).
// ═══════════════════════════════════════════════════════════════

interface PageProps {
  params: Promise<{ slug: string }>;
}

async function loadPost(slug: string) {
  if (!slug || slug.length > 200) return null;
  const post = await db.blogPost.findUnique({ where: { slug } });
  // غير المنشور ليس صفحة عامة — notFound صادق
  return post && post.status === "published" ? post : null;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const post = await loadPost(slug);
  if (!post) {
    return {
      title: "المقال غير موجود | STANDARD",
      robots: { index: false, follow: false },
    };
  }

  const base = await siteUrl();
  const title = `${post.title} | STANDARD`;
  const description =
    post.excerpt?.trim() ||
    buildContentBrief(post.content) ||
    "مقال من مجلة STANDARD — هنا الأصول بضمان رقمي.";
  const image = post.imageUrl || null;

  return {
    metadataBase: base,
    title,
    description,
    alternates: { canonical: `/blog/${post.slug}` },
    openGraph: {
      type: "article",
      siteName: "STANDARD",
      locale: "ar_DZ",
      title,
      description,
      publishedTime: post.createdAt.toISOString(),
      ...(image ? { images: [{ url: image, alt: post.title }] } : {}),
    },
    twitter: {
      card: image ? "summary_large_image" : "summary",
      title,
      description,
      ...(image ? { images: [image] } : {}),
    },
  };
}

export default async function BlogPostPage({ params }: PageProps) {
  const { slug } = await params;
  const post = await loadPost(slug);
  if (!post) notFound();

  const html = renderRichContentServer(post.content ?? "");
  const brief =
    post.excerpt?.trim() || buildContentBrief(post.content) || undefined;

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

      {/* ── المقال ───────────────────────────────────────────── */}
      <article className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6">
        <div className="overflow-hidden rounded-[32px] border border-white/10 bg-sovereign-obsidian/70 backdrop-blur-xl">
          {post.imageUrl && (
            <div className="relative aspect-[16/9] w-full overflow-hidden bg-white/5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={post.imageUrl}
                alt={post.title}
                className="h-full w-full object-cover"
              />
            </div>
          )}

          <div className="flex flex-col gap-5 p-6 sm:p-8">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex items-center gap-1.5 rounded-full bg-sovereign-gold/10 px-3 py-1 text-[11px] font-bold text-sovereign-gold">
                <Newspaper className="h-3.5 w-3.5" />
                مجلة STANDARD
              </span>
              {post.category && (
                <span className="rounded-full bg-white/5 px-3 py-1 text-[11px] font-bold text-white/60">
                  {post.category}
                </span>
              )}
            </div>

            <h1 className="text-2xl font-black tracking-tight text-white sm:text-3xl">
              {post.title}
            </h1>

            {brief && (
              <p className="text-sm leading-relaxed text-white/60">{brief}</p>
            )}

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-white/5 pt-4 text-[11px] font-bold text-white/45">
              {post.authorName && (
                <span className="flex items-center gap-1.5">
                  <User className="h-3.5 w-3.5 text-white/35" />
                  بقلم {post.authorName}
                </span>
              )}
              {post.readTime ? (
                <span className="flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-white/35" />
                  {post.readTime} دقيقة قراءة
                </span>
              ) : null}
              <time
                dateTime={post.createdAt.toISOString()}
                className="flex items-center gap-1.5"
              >
                <BookOpen className="h-3.5 w-3.5 text-white/35" />
                {new Date(post.createdAt).toLocaleDateString("ar-DZ", {
                  year: "numeric",
                  month: "long",
                  day: "numeric",
                })}
              </time>
            </div>

            {/* المحتوى المصيَّر آمناً خادمياً — escape-first ثم قائمة سماح صارمة */}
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
                [&_blockquote]:border-e-2 [&_blockquote]:border-sovereign-gold/40 [&_blockquote]:pe-4 [&_blockquote]:text-white/70
                [&_img]:mx-auto [&_img]:rounded-2xl
                [&_table]:w-full [&_th]:p-2 [&_th]:text-white [&_td]:p-2 [&_td]:text-white/60
              `}
              dangerouslySetInnerHTML={{ __html: html }}
            />

            {/* CTA — العودة إلى التطبيق التفاعلي */}
            <Link
              href="/?tab=blog"
              className="mt-2 flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-sovereign-gold px-6 text-sm font-black text-sovereign-black transition hover:brightness-110"
            >
              <Newspaper className="h-4 w-4" />
              تصفّح المجلة كاملة
            </Link>
            <p className="text-center text-[11px] font-bold leading-relaxed text-white/35">
              الكراء والسداد والضمان الرقمي والعقد الموقّع — كله داخل تطبيق
              STANDARD الآمن.{" "}
              <Link
                href="/"
                className="text-white/55 underline-offset-4 hover:text-sovereign-gold hover:underline"
              >
                تصفّح الكتالوج
              </Link>
            </p>
          </div>
        </div>
      </article>

      {/* ── تذييل ─────────────────────────────────────────────── */}
      <footer className="mt-auto border-t border-white/5 py-6">
        <p className="px-4 text-center text-[11px] font-bold tracking-wider text-white/35">
          STANDARD — هنا الأصول بضمان رقمي · كراء + بيع © 2025
        </p>
      </footer>
    </main>
  );
}
