import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

/**
 * اقتراحات البحث العام (بلا مصادقة) — GET ?q=: أعلى 8 منتجات متاحة
 * يطابق اسمها العربي أو اللاتيني عبارة البحث؛ أقل من حرفين → قائمة فارغة.
 * النتيجة: [{ id, nameAr, primaryImage }] — منقول من النسخة القديمة مع
 * تكييف الشكل (المعرّف والصورة) والحد الأدنى للحرفين وعدد النتائج 8.
 */

export async function GET(req: NextRequest) {
  try {
    const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";

    if (q.length < 2) {
      return NextResponse.json([]);
    }

    const products = await db.product.findMany({
      where: {
        OR: [
          { nameAr: { contains: q } },
          { name: { contains: q } },
        ],
        isAvailable: true,
      },
      select: {
        id: true,
        nameAr: true,
        name: true,
        primaryImage: true,
      },
      take: 8,
      orderBy: { rating: "desc" },
    });

    return NextResponse.json(
      products.map((p) => ({
        id: p.id,
        nameAr: p.nameAr || p.name,
        primaryImage: p.primaryImage,
      }))
    );
  } catch (e) {
    console.error("search-suggestions GET error:", e);
    return NextResponse.json(
      { error: "حدث خطأ أثناء جلب اقتراحات البحث" },
      { status: 500 }
    );
  }
}
