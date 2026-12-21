import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";

/**
 * GET /api/blog/[id] — تفصيل مقال المجلة (من القديم):
 * يقبل المعرف الصريح أو الـslug. المحتوى الكامل للمقال المنشور فقط.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    const post = await db.blogPost.findFirst({
      where: {
        status: "published",
        OR: [{ id }, { slug: id }],
      },
    });
    if (!post) {
      return NextResponse.json({ error: "المقال غير موجود" }, { status: 404 });
    }

    return NextResponse.json({
      post: {
        id: post.id,
        title: post.title,
        slug: post.slug,
        excerpt: post.excerpt,
        content: post.content,
        imageUrl: post.imageUrl,
        category: post.category,
        readTime: post.readTime,
        authorName: post.authorName,
        createdAt: post.createdAt.toISOString(),
      },
    });
  } catch (e) {
    logger.error("api/api/blog/[id]", "blog detail error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل المقال — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
