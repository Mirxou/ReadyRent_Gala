import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";

/**
 * GET /api/cms/pages — قائمة صفحات المحتوى المنشورة.
 * منقول من _legacy_app/api/cms/pages/route.ts مع تقليص الاستجابة إلى
 * (slug, title, updatedAt) — المحتوى الكامل يُجلب من مسار [slug].
 * ملاحظة: علم `?all=true` القديم كان يكشف المسودات بلا مصادقة — أُسقط
 * عمداً؛ الإدارة تستخدم مساراتها الخاصة.
 */
export async function GET(_req: NextRequest) {
  try {
    const pages = await db.cMSPage.findMany({
      where: { status: "published" },
      orderBy: { updatedAt: "desc" },
      select: { slug: true, title: true, updatedAt: true },
    });

    return NextResponse.json({
      pages: pages.map((p) => ({
        slug: p.slug,
        title: p.title,
        updatedAt: p.updatedAt.toISOString(),
      })),
    });
  } catch (e) {
    logger.error("api/api/cms/pages", "cms pages error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل الصفحات — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
