// ═══════════════════════════════════════════════════════════════
// PHASE-I1 — مساعد البحث غير الحسّاس لحالة الأحرف (متعدد الموفرين)
// ═══════════════════════════════════════════════════════════════
// SQLite: LIKE غير حسّاس لحالة الأحرف ASCII افتراضياً، وتمرير
// mode: "insensitive" إلى Prisma على SQLite يُرفض (خطأ تحقق P1017) —
// لذا كان كل البحث نصياً { contains: q } عارياً وهو صحيح اليوم.
//
// PostgreSQL: contains = LIKE حسّاس لحالة الأحرف — لو بقيت الاستدعاءات
// عارية لَفقد المستخدم نتائج البحث ذات الحالة المختلفة بصمت لحظة
// القطع (البند 2 الموثّق في رأس prisma/schema.prisma: catalog +
// admin/users + artisans).
//
// العقد المثبَّت:
//   • كل بحث نصي في الكود يمر عبر ciContains(q) — لا { contains } عارية
//     في مسارات البحث الثلاثة.
//   • الدالة تقرأ DATABASE_URL عند كل نداء بلا ذاكرة مؤقتة — إذا انقلبت
//     البيئة فعلياً إلى PostgreSQL يتقلّب السلوك تلقائياً بلا إعادة
//     توليد عميل ولا تفرّع كود مختلف بين البيئتين.
//   • mode يُرسَل فقط على فرع PostgreSQL — لا يصل إلى SQLite إطلاقاً.
// ═══════════════════════════════════════════════════════════════

const POSTGRES_SCHEMES = ["postgres://", "postgresql://"] as const;

/** هل مصدر البيانات الحالي PostgreSQL؟ (بادئتا postgres:// وpostgresql://) */
export function isPostgresDatabase(): boolean {
  const url = process.env.DATABASE_URL ?? "";
  return POSTGRES_SCHEMES.some((scheme) => url.startsWith(scheme));
}

/**
 * فلتر contains صالح للاستعلامات النصية في Prisma.
 * `mode` اختياري في النوع لأن فرع SQLite لا يبنيه أصلاً — والواجهة
 * الهيكلية تكفي لتمرير النتيجة إلى حقول StringFilter في أيٍّ من
 * البيئتين دون صبّ Types صريح.
 */
export type CiContainsFilter = { contains: string; mode?: "insensitive" };

/**
 * بحث "يحتوي على" غير حسّاس لحالة الأحرف:
 *   - PostgreSQL → { contains: q, mode: "insensitive" } (ILIKE)
 *   - SQLite     → { contains: q } (LIKE غير حسّاس ASCII أصلاً)
 */
export function ciContains(q: string): CiContainsFilter {
  return isPostgresDatabase()
    ? { contains: q, mode: "insensitive" }
    : { contains: q };
}
