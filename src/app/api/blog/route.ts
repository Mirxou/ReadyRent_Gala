import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";

/** GET /api/blog — مجلة المنصة (المنشورات المتاحة) */
export async function GET(_req: NextRequest) {
  try {
    const posts = await db.blogPost.findMany({
      where: { status: "published" },
      orderBy: { createdAt: "desc" },
      take: 12,
    });

    return NextResponse.json({
      posts: posts.map((p) => ({
        id: p.id,
        title: p.title,
        slug: p.slug,
        excerpt: p.excerpt,
        imageUrl: p.imageUrl,
        category: p.category,
        readTime: p.readTime,
        authorName: p.authorName,
        createdAt: p.createdAt.toISOString(),
      })),
    });
  } catch (e) {
    logger.error("api/api/blog", "blog error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل المجلة — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
