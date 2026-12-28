// ═══════════════════════════════════════════════════════════════
// Phase K — صياغة إحصاءات المنصة الحيّة (المصدر الوحيد للعرضية)
// بديل أرقام catalog-hero الثابتة (1250+ / 86+ / 48 / 98%): الأرقام
// تُحسب من القاعدة في GET /api/stats ثم تُصاغ هنا إلى صفوف شريط
// الإحصاءات. الدوال نقية خالصة (بلا DB/شبكة) — قابلة للاختبار.
//
// قواعد الصدق البصري المثبتة:
//   • المنتجات والبائعون يظهران دائماً بأرقامهم الفعلية — حتى لو 0،
//     فالصفر حقيقة تُعرض ولا يُخترع رقم مكانها.
//   • أي قيمة غير عددية تُعرض 0 — لا NaN يصل الواجهة أبداً.
//   • «مواقع مغطاة» تظهر فقط عند وجود منتجات موقّعة بموقع فعلية.
//   • «رضا المستأجرين» يظهر فقط عند وجود تقييمات معتمدة، ويُحسب من
//     متوسطها الحقيقي (مقرّب، محصور 0-100) — لا نسبة تسويقية ثابتة.
// ═══════════════════════════════════════════════════════════════

/** الأرقام الخام كما يردّها GET /api/stats — كلها من القاعدة. */
export interface PlatformStatsRaw {
  /** منتجات متاحة للكراء (isAvailable + listingType=rental) */
  products: number;
  /** بائعون نشطون معتمدون (isActive + isVerified) */
  vendors: number;
  /** عدد المواقع الفريدة الموقّعة في المنتجات المتاحة */
  locations: number;
  /** نسبة الرضا 0-100 من متوسط التقييمات المعتمدة — null بلا تقييمات */
  satisfactionPct: number | null;
}

/** صف واحد في شريط الإحصاءات (نفس شكل SovereignStat). */
export interface PlatformStat {
  value: number;
  suffix: string;
  label: string;
}

/** نسبة الرضا من متوسط تقييم — نقية، محصورة 0-100، null عند غياب المتوسط. */
export function satisfactionPctFromAvg(
  avgRating: number | null | undefined
): number | null {
  if (avgRating == null || !Number.isFinite(avgRating)) return null;
  const clamped = Math.min(5, Math.max(0, avgRating));
  return Math.round((clamped / 5) * 100);
}

/** عدّاد عرض آمن: أي قيمة غير عددية/سالبة تُعرض 0 — لا NaN في الواجهة. */
function safeCount(n: number): number {
  const v = Math.trunc(Number(n));
  return Number.isFinite(v) ? Math.max(0, v) : 0;
}

/** تحويل الأرقام الخام إلى صفوف عربية بترتيب عرض ثابت:
 *  منتجات ← بائعون ← مواقع (عند وجودها) ← رضا (عند وجوده). */
export function shapePlatformStats(raw: PlatformStatsRaw): PlatformStat[] {
  const stats: PlatformStat[] = [
    { value: safeCount(raw.products), suffix: "", label: "منتج للكراء" },
    { value: safeCount(raw.vendors), suffix: "", label: "حرفي معتمد" },
  ];
  if (Number.isFinite(raw.locations) && raw.locations > 0) {
    stats.push({ value: raw.locations, suffix: "", label: "مواقع مغطاة" });
  }
  if (raw.satisfactionPct != null && Number.isFinite(raw.satisfactionPct)) {
    const pct = Math.min(100, Math.max(0, Math.round(raw.satisfactionPct)));
    stats.push({ value: pct, suffix: "%", label: "رضا المستأجرين" });
  }
  return stats;
}
