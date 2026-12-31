// ═══════════════════════════════════════════════════════════════
// STANDARD — درع BigInt على PostgreSQL (Phase L — RUNBOOK §6)
//
// المشكلة: على PostgreSQL تعيد Prisma قيم أعمدة المال الـ24 كـ
// `bigint` (لا `number`)، و JSON.stringify(bigint) يرمي TypeError —
// أي استجابة JSON أو حمولة RSC تحمل مالاً خاماً تنفجر يوم القطع.
//
// الحل الموحّد (حد قراءة واحد بدل ~75 ملفاً): امتداد Prisma
// `$extends({ query })` يعمّق-يمشي (deep-walk) كل ناتج استعلام —
// بما فيه نتائج `$transaction` و aggregate/groupBy — ويحوّل كل
// bigint إلى number. على SQLite لا يوجد bigint في النتائج أصلاً
// فالتمشيط لا-عملية (no-op)، وعلى PG يتسلم `bigint` ويعيد `number`
// (دقة مثالية: المال دز صحيح < 2^53). الكتابة لا تتأثر: كل
// increment/decrement يقبل number على المخططين، وكل الحساب يبقى
// داخل postMoneyEvent.
//
// لماذا `query` لا `result`؟ حصيلة تدقيق Phase L: مكون `result`
// (needs/compute) لا يُطبَّق إطلاقاً في بيئتنا (Prisma 6.19.3 تحت
// bun وnode — الحقول المحسوبة لا تُنتخب ولا تُحسب بصمت)، بينما
// مكون `query` يعمل على قراءة $transaction كذلك. التحقق الزمني
// مثبَّت في scripts/verify-pg-search.mjs وتقرير Phase L.
//
// مصدر قائمة الأعمدة الرسمي: رأس prisma/schema.postgresql.prisma
// ("Money columns converted — 24 fields / 20 models"). التحويل هنا
// عام على bigint (الحقول المالية هي وحدها bigint في المخططين) —
// أي إضافة مستقبلية لعمود BigInt تُغطّى تلقائياً بلا تعديل هنا.
// ═══════════════════════════════════════════════════════════════

/**
 * مشي عميق يحوّل bigint إلى number في الأنواع التالية حصراً:
 * مصفوفات وكائنات صرفة (نتائج Prisma). التواريخ/الBuffers/غيرها
 * تمر كما هي — لا دائرة مرجعية في نتائج استعلام Prisma.
 */
function convertBigintDeep(value: unknown): unknown {
  if (typeof value === "bigint") return Number(value);
  if (Array.isArray(value)) {
    let changed = false;
    const out = new Array<unknown>(value.length);
    for (let i = 0; i < value.length; i++) {
      out[i] = convertBigintDeep(value[i]);
      if (out[i] !== value[i]) changed = true;
    }
    return changed ? out : value;
  }
  if (
    value !== null &&
    typeof value === "object" &&
    !(value instanceof Date) &&
    !(value instanceof Uint8Array) &&
    !(value instanceof Map) &&
    !(value instanceof Set)
  ) {
    const src = value as Record<string, unknown>;
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(src)) {
      out[k] = convertBigintDeep(v);
      if (out[k] !== v) changed = true;
    }
    return changed ? out : src;
  }
  return value;
}

/** درع القراءة — يُطبَّق مرة واحدة على عميل db الموحّد (src/lib/db.ts). */
export const bigintReadGuard = {
  query: {
    $allModels: {
      async $allOperations({ args, query }: { args: unknown; query: (a: unknown) => Promise<unknown> }) {
        return convertBigintDeep(await query(args));
      },
    },
  },
};
