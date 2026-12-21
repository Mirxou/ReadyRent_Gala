import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { parseJsonArray } from "@/lib/utils";
import ZAI from "z-ai-web-dev-sdk";

/**
 * GET /api/products/[id]/recommendations — التوصيات الذكية للمنتج (عام).
 * يختار نموذج اللغة (z-ai-web-dev-sdk — جهة الخادم حصراً) أقرب 4 منتجات
 * لمستأجر يتصفح المنتج الحالي، داخل مهلة 5 ثوانٍ عبر Promise.race،
 * مع تراجع صامت عند البطء/الخطأ: نفس التصنيف حسب (التقييم ثم درجة الثقة)،
 * وإلا الأعلى عالمياً.
 */

const LLM_TIMEOUT_MS = 5_000;
const MAX_RECOMMENDATIONS = 4;

/** حقول المرشح المطلوبة للترشيح والإخراج */
const candidateSelect = {
  id: true,
  nameAr: true,
  pricePerDay: true,
  rating: true,
  trustScore: true,
  images: true,
  primaryImage: true,
  categoryId: true,
  category: { select: { nameAr: true } },
} as const;

/** يحل الصورة الرئيسية كما في مسار الكتالوج: primaryImage ثم is_main ثم الأولى. */
function resolvePrimaryImage(p: { images: string; primaryImage: string | null }): string | null {
  const images = parseJsonArray<{ url?: string; is_main?: boolean }>(p.images);
  return p.primaryImage || images.find((i) => i?.is_main)?.url || images[0]?.url || null;
}

/** الترتيب الهيبوي: التقييم تنازلياً ثم درجة الثقة تنازلياً. */
function byRatingThenTrust(
  a: { rating: number; trustScore: number },
  b: { rating: number; trustScore: number }
): number {
  return b.rating - a.rating || b.trustScore - a.trustScore;
}

/** نداء النموذج داخل سباق مع مهلة 5 ثوانٍ — يعود null عند البطء/الخطأ (لا خطأ للمستخدم). */
async function askModel(prompt: string): Promise<string | null> {
  const call = (async (): Promise<string | null> => {
    try {
      const zai = await ZAI.create();
      const completion = await zai.chat.completions.create({
        messages: [
          {
            role: "assistant",
            content:
              "أنت مساعد توصيات لمنصة تأجير أزياء فاخرة. تجيب حصراً بمصفوفة JSON لمعرّفات المنتجات.",
          },
          { role: "user", content: prompt },
        ],
        thinking: { type: "disabled" },
      });
      return completion.choices[0]?.message?.content ?? null;
    } catch {
      return null;
    }
  })();

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), LLM_TIMEOUT_MS);
  });
  try {
    return await Promise.race([call, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    // 1) المنتج الحالي — 404 عربية عند الغياب
    const product = await db.product
      .findUnique({
        where: { id },
        select: {
          id: true,
          nameAr: true,
          pricePerDay: true,
          rating: true,
          listingType: true,
          categoryId: true,
          category: { select: { nameAr: true } },
        },
      })
      .catch(() => null);

    if (!product) {
      return NextResponse.json({ error: "المنتج غير موجود" }, { status: 404 });
    }

    // 2) المرشحون: متاحون، بلا المنتج نفسه، نفس نوع الإدراج مفضل (حرفي من القديم)
    let candidates = await db.product.findMany({
      where: { id: { not: product.id }, isAvailable: true, listingType: product.listingType },
      orderBy: [{ rating: "desc" }, { trustScore: "desc" }],
      take: 40,
      select: candidateSelect,
    });

    // توسيع النطاق عند خلو نفس نوع الإدراج
    if (candidates.length === 0) {
      candidates = await db.product.findMany({
        where: { id: { not: product.id }, isAvailable: true },
        orderBy: [{ rating: "desc" }, { trustScore: "desc" }],
        take: 40,
        select: candidateSelect,
      });
    }

    // لا مرشحين إطلاقاً — قائمة فارغة (تُخفى في الواجهة بلا خطأ)
    if (candidates.length === 0) {
      return NextResponse.json({ recommendations: [] });
    }

    // 3) الترتيب الهيبوي: نفس التصنيف (تقييم ثم ثقة)، وإلا الأعلى عالمياً
    const sameCategory = candidates
      .filter((c) => c.categoryId === product.categoryId)
      .sort(byRatingThenTrust);
    const fallback = (
      sameCategory.length > 0 ? sameCategory : [...candidates].sort(byRatingThenTrust)
    ).slice(0, MAX_RECOMMENDATIONS);

    // 4) موجز عربي مضغوط للنموذج: المنتج الحالي + قائمة مرشحين مرقّمة
    const lines = candidates.map(
      (c, i) =>
        `${i + 1}. ${c.id} | ${c.nameAr} | ${c.category?.nameAr ?? "بلا تصنيف"} | ${c.pricePerDay} دج/اليوم | تقييم ${c.rating} | ثقة ${c.trustScore}`
    );
    const prompt = [
      "منصة تأجير أزياء فاخرة. المستأجر يتصفح المنتج التالي:",
      `- الاسم: ${product.nameAr}`,
      `- التصنيف: ${product.category?.nameAr ?? "بلا تصنيف"}`,
      `- السعر اليومي: ${product.pricePerDay} دج/اليوم`,
      `- التقييم: ${product.rating}`,
      "",
      "المنتجات المرشحة المتاحة للإيجار:",
      ...lines,
      "",
      `اختر ${MAX_RECOMMENDATIONS} منتجات هي الأكثر ملاءمة لمستأجر يتصفح المنتج أعلاه (تناسب التصنيف والسعر والجودة)، ورتّبها بالملاءمة.`,
      "أجب حصراً بمصفوفة JSON لمعرّفات المنتجات المختارة بالترتيب، دون أي نص آخر.",
      'مثال للصيغة فقط: ["aaaa0000bbbb0000cccc0000","dddd1111eeee1111ffff1111"]',
    ].join("\n");

    // 5) نداء النموذج داخل مهلة 5 ثوانٍ — تراجع صامت عند البطء/الخطأ
    const modelText = await askModel(prompt);

    // 6) قراءة المعرّفات بترتيب النموذج (regex الوصيّة نفسها: /[a-z0-9]{20,}/g)
    const byId = new Map(candidates.map((c) => [c.id, c] as const));
    let picked: typeof candidates = [];
    if (modelText) {
      const ids = modelText.match(/[a-z0-9]{20,}/g) ?? [];
      for (const mid of ids) {
        const hit = byId.get(mid);
        if (hit && !picked.some((p) => p.id === hit.id)) picked.push(hit);
      }
      picked = picked.slice(0, MAX_RECOMMENDATIONS);
    }

    // 7) أقل من اثنين؟ نكمل من الترتيب الهيبوي (بلا تكرار)
    if (picked.length < 2) {
      for (const f of fallback) {
        if (picked.length >= MAX_RECOMMENDATIONS) break;
        if (!picked.some((p) => p.id === f.id)) picked.push(f);
      }
    }

    return NextResponse.json({
      recommendations: picked.map((c) => ({
        id: c.id,
        nameAr: c.nameAr,
        pricePerDay: c.pricePerDay,
        primaryImage: resolvePrimaryImage(c),
        rating: c.rating,
      })),
    });
  } catch (e) {
    logger.error("api/api/products/[id]/recommendations", "recommendations error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "حدث خطأ أثناء جلب التوصيات" },
      { status: 500 }
    );
  }
}
