import type { MetadataRoute } from "next";
import { db } from "@/lib/db";
import { siteUrl } from "@/lib/site-url";

// ═══════════════════════════════════════════════════════════════
// G3 + J3 — خريطة الموقع الدينامية /sitemap.xml
// تغطية صادقة — كل URL مدرج يُجيب 200 فعلاً بمحتوى حقيقي:
//   • الجذر (الـSPA بكل تبويباته العامة)
//   • /products/<id> لكل منتج متاح (isAvailable=true)
//   • /cms/<slug> لكل صفحة CMS منشورة (J3 — مسار خادمي حقيقي محل
//     /?tab=cms&slug= القديم)
//   • /blog/<slug> لكل مقال منشور (J3 — مسار خادمي حقيقي محل
//     /?tab=blog القديم)
// لا يُدرج: /reset-password (رموز خاصة — noindex) ولا تبويبات
// المصادقة (روابط حالة عميلة لا محتوى خادمياً).
// headers() في siteUrl يجعلها ديناميكية بالطلب + revalidate ساعي.
// ═══════════════════════════════════════════════════════════════

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = await siteUrl();
  const root = `${base.origin}`;

  const [activeProducts, cmsPages, publishedBlog] = await Promise.all([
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
    db.blogPost.findMany({
      where: { status: "published" },
      select: { slug: true, updatedAt: true },
      orderBy: { updatedAt: "desc" },
      take: 2000,
    }),
  ]);

  return [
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
    // J3: مسارات CMS الخادمية الحقيقية
    ...cmsPages.map((c) => ({
      url: `${root}/cms/${encodeURIComponent(c.slug)}`,
      lastModified: c.updatedAt,
      changeFrequency: "monthly" as const,
      priority: 0.3,
    })),
    // J3: مقالات المجلة الخادمية الحقيقية
    ...publishedBlog.map((b) => ({
      url: `${root}/blog/${encodeURIComponent(b.slug)}`,
      lastModified: b.updatedAt,
      changeFrequency: "weekly" as const,
      priority: 0.4,
    })),
  ];
}
