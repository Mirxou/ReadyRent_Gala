import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import { db } from "@/lib/db";
import { parseJsonArray } from "@/lib/utils";
import { rateLimit, getClientIp } from "@/lib/rate-limiter";
import ZAI from "z-ai-web-dev-sdk";

/**
 * GET /api/products/[id]/recommendations — التوصيات الذكية للمنتج (عام).
 * يختار نموذج اللغة (z-ai-web-dev-sdk — جهة الخادم حصراً) أقرب 4 منتجات
 * لمستأجر يتصفح المنتج الحالي، داخل مهلة 5 ثوانٍ عبر Promise.race،
 * مع تراجع صامت عند البطء/الخطأ: نفس التصنيف حسب (التقييم ثم درجة الثقة)،
 * وإلا الأعلى عالمياً.
 *
 * ── F3 (Phase F): درء استنزاف تكلفة LLM ──
 * المسار عام — زاحف مجهول أو حلقة تصفّح كانت تستدعي النموذج على كل
 * مشاهدة صفحة. الآن طيتان:
 *   1. ذاكرة مؤقتة قصيرة لكل productId (TTL 10 دقائق، سقف 300 مدخل
 *      مع إخلاء أقدم إدخال) — الضربة المخزنة تعود فوراً بلا DB ولا LLM.
 *   2. حد معدل لكل IP على المسار المكلف فقط (10/دقيقة) — الضربات
 *      المخزنة لا تستهلك الحد فلا يُعاقَب التصفّح الطبيعي.
 */

const LLM_TIMEOUT_MS = 5_000;
const MAX_RECOMMENDATIONS = 4;

// ── F3: ذاكرة مؤقتة لكل منتج — TTL 10 دقائق + سقف حجم مع إخلاء FIFO ──
const REC_CACHE_TTL_MS = 10 * 60 * 1000;
const REC_CACHE_MAX_ENTRIES = 300;

interface RecCacheEntry {
  at: number;
  payload: {
    recommendations: {
      id: string;
      nameAr: string;
      pricePerDay: number;
      primaryImage: string | null;
      rating: number;
    }[];
  };
}

const recCache = new Map<string, RecCacheEntry>();

function cacheGet(productId: string): RecCacheEntry | null {
  const hit = recCache.get(productId);
  if (!hit) return null;
  if (Date.now() - hit.at >= REC_CACHE_TTL_MS) {
    recCache.delete(productId);
    return null;
  }
  return hit;
}

function cacheSet(productId: string, payload: RecCacheEntry["payload"]): void {
  // إخلاء أقدم الإدخالات عند تجاوز السقف — Map يحفظ ترتيب الإدراج
  while (recCache.size >= REC_CACHE_MAX_ENTRIES) {
    const oldest = recCache.keys().next().value;
    if (oldest === undefined) break;
    recCache.delete(oldest);
  }
  recCache.set(productId, { at: Date.now(), payload });
}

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
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    // ── F3 (1/2): الضربة المخزنة تعود فوراً — بلا DB ولا LLM ولا عدّ حد ──
    const cached = cacheGet(id);
    if (cached) {
      return NextResponse.json(cached.payload);
    }

    // ── F3 (2/2): حد معدل لكل IP على المسار المكلف (10/دقيقة) ──
    const rl = await rateLimit(`llm-recommend:${getClientIp(req)}`, 10, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "طلبات كثيرة — حاول بعد قليل" },
        { status: 429 }
      );
    }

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

    const payload = {
      recommendations: picked.map((c) => ({
        id: c.id,
        nameAr: c.nameAr,
        pricePerDay: Number(c.pricePerDay), // Number(): درع Phase L
        primaryImage: resolvePrimaryImage(c),
        rating: c.rating,
      })),
    };

    // F3: تخزين النتيجة في الذاكرة المؤقتة (TTL 10 دقائق) قبل العودة
    cacheSet(id, payload);

    return NextResponse.json(payload);
  } catch (e) {
    logger.error("api/products/[id]/recommendations", "recommendations error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "حدث خطأ أثناء جلب التوصيات" },
      { status: 500 }
    );
  }
}
