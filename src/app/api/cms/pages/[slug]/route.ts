import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";

/**
 * GET /api/cms/pages/[slug] — صفحة محتوى واحدة.
 * منقول من _legacy_app/api/cms/pages/[slug]/route.ts:
 * يقبل الـslug أو المعرف الصريح (كما في مسار المجلة)، ولا يُرجع
 * إلا الصفحات المنشورة — 404 عربي عند غيابها.
 * PUT/DELETE الإدارية القديمة خارج نطاق هذه المهمة (لوحة الإدارة).
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;

    const page = await db.cMSPage.findFirst({
      where: { status: "published", OR: [{ slug }, { id: slug }] },
    });
    if (!page) {
      return NextResponse.json({ error: "الصفحة غير موجودة" }, { status: 404 });
    }

    return NextResponse.json({
      page: {
        id: page.id,
        title: page.title,
        slug: page.slug,
        content: page.content ?? "",
        status: page.status,
        createdAt: page.createdAt.toISOString(),
        updatedAt: page.updatedAt.toISOString(),
      },
    });
  } catch (e) {
    logger.error("api/api/cms/pages/[slug]", "cms page detail error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل الصفحة — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
