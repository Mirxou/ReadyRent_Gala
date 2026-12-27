import type { MetadataRoute } from "next";
import { db } from "@/lib/db";
import { siteUrl } from "@/lib/site-url";

// ═══════════════════════════════════════════════════════════════
// G3 — خريطة الموقع الدينامية /sitemap.xml
// تغطية صادقة — كل URL مدرج يُجيب 200 فعلاً بمحتوى حقيقي:
//   • الجذر (الـSPA بكل تبويباته العامة)
//   • /products/<id> لكل منتج متاح (isAvailable=true)
//   • /?tab=cms&slug=<slug> لكل صفحة CMS منشورة (تعمل للضيف والداخل
//     معاً — إصلاح G2 لبوابة العرض)
//   • /?tab=blog للمجلة (مقالات المدونة تُعرض قائمة داخل التبويب —
//     لا صفحة مستقلة لكل مقال بعد، فلا ندرج روابط غير موجودة)
// لا يُدرج: /reset-password (رموز خاصة — noindex) ولا تبويبات
// المصادقة (روابط حالة عميلة لا محتوى خادمياً).
// headers() في siteUrl يجعلها ديناميكية بالطلب + revalidate ساعي.
// ═══════════════════════════════════════════════════════════════

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = await siteUrl();
  const root = `${base.origin}`;

  const [activeProducts, cmsPages, publishedBlogCount] = await Promise.all([
    db.product.findMany({
      where: { isAvailable: true },
      select: { id: true, updatedAt: true },
      orderBy: { updatedAt: "desc" },
      take: 5000,
    }),
    db.cMSPage.findMany({
      where: { status: "published" },
      select: { slug: true, updatedAt: true },
    }),
    db.blogPost.count({ where: { status: "published" } }),
  ]);

  const entries: MetadataRoute.Sitemap = [
    {
      url: `${root}/`,
      changeFrequency: "daily",
      priority: 1,
    },
    ...activeProducts.map((p) => ({
      url: `${root}/products/${p.id}`,
      lastModified: p.updatedAt,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    ...cmsPages.map((c) => ({
      url: `${root}/?tab=cms&slug=${encodeURIComponent(c.slug)}`,
      lastModified: c.updatedAt,
      changeFrequency: "monthly" as const,
      priority: 0.3,
    })),
  ];

  // المجلة — مدخل واحد (قائمة المقالات المنشورة داخل التبويب)
  if (publishedBlogCount > 0) {
    entries.push({
      url: `${root}/?tab=blog`,
      changeFrequency: "weekly",
      priority: 0.4,
    });
  }

  return entries;
}
