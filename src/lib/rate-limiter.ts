// ═══════════════════════════════════════════════════════════════
// STANDARD — In-Memory Rate Limiter (سيادي، بلا Redis)
// منقول من lib/rate-limiter.ts القديم مع إسقاط طبقة Redis —
// التخزين المحلي للذاكرة يكفي لنسخة التطوير أحادية النسخة.
// A-STATE: قيد معماري موثق — هذه الخرائط (وقفل الدخول وOTP) تتصفر
// عند إعادة التشغيل ولا تتشارك بين النسخ؛ التوسع الأفقي يوجب ترحيلها
// إلى مخزن مشترك (Prisma/Redis) قبل أي نسخة ثانية (فحص الإقلاع يحذر).
// نفس أسماء الدوال القديمة كي تُنقل المسارات القديمة حرفيًا.
// ═══════════════════════════════════════════════════════════════

// ═══════════════════════════════════════════════════════════════
// تجاوز الاختبار (TEST-RL-BYPASS): الاختبارات تضرب الخادم الحي بجولات
// متتالية داخل نفس النافذة الزمنية فتتشارك مفاتيح IP وتأكل حدودها
// (create 20/دقيقة) فيبدو 39/39 ثم 429 في الجولة التالية — تقلب
// زائف لا يمس الكود. الحل: طلبات تحمل رأس السر تُعامل بـ IP مرسل
// خاص لا تُحصى له الأنحاء، بشرطين صارمين:
// 1) NODE_ENV !== "production" — في الإنتاج الرأس مُهمَل كلياً،
//    إلا إذا ضُبطت راية الاختبار الصريحة CI_RL_BYPASS=1 (حصرياً
//    لبيئة CI التي تختبر ضد خادم standalone إنتاجي — CI-FIX).
// 2) الرأس يجب أن يطابق RATE_LIMIT_BYPASS_SECRET (افتراضي محلي).
// ═══════════════════════════════════════════════════════════════

export const RL_BYPASS_IP = "rl-bypass-client";

/** هل يحق لهذا الطلب تجاوز المحدِّد؟ (اختبارات فقط — مستحيل في الإنتاج بلا راية صريحة) */
export function isRateLimitBypassed(request: Request): boolean {
  // CI-TESTS (CI-FIX): بواب الاختبار الصريح تحت runtime إنتاجي —
  // بلا CI_RL_BYPASS=1 يبقى الرأس مُهمَلاً في الإنتاج تماماً كما كان.
  if (
    process.env.NODE_ENV === "production" &&
    process.env.CI_RL_BYPASS !== "1"
  ) {
    return false;
  }
  const expected =
    process.env.RATE_LIMIT_BYPASS_SECRET ?? "local-test-bypass";
  return request.headers.get("x-rl-bypass") === expected;
}

interface RateLimitResult {
  allowed: boolean;
  retryAfterMs: number;
}

interface RateLimitEntry {
  timestamps: number[];
}

const memoryStore = new Map<string, RateLimitEntry>();

/** نافذة منزلقة بالطوابع الزمنية — ذرية داخل العملية */
function rateLimitMemory(
  key: string,
  maxAttempts: number,
  windowMs: number
): RateLimitResult {
  // مفتاح العميل المرسل (اختبارات) — عدّه معطّل دائماً
  if (key.includes(RL_BYPASS_IP)) return { allowed: true, retryAfterMs: 0 };
  const now = Date.now();

  // تنظيف انتهازي بدل مؤقّت الوحدة: كل كتابة تقطف المفاتيح المنتهية
  // (نفس منطق الفلترة لكل مفتاح) — لا تسريب مؤقتات عند hot-reload،
  // ولا آلية module-scope بلا مسار إيقاف.
  for (const [k, e] of memoryStore) {
    e.timestamps = e.timestamps.filter((t) => now - t < 3600000);
    if (e.timestamps.length === 0) memoryStore.delete(k);
  }

  const entry = memoryStore.get(key) ?? { timestamps: [] };
  entry.timestamps = entry.timestamps.filter((t) => now - t < windowMs);

  if (entry.timestamps.length >= maxAttempts) {
    const oldest = entry.timestamps[0];
    memoryStore.set(key, entry);
    return {
      allowed: false,
      retryAfterMs: Math.max(oldest + windowMs - now, 1000),
    };
  }

  entry.timestamps.push(now);
  memoryStore.set(key, entry);
  return { allowed: true, retryAfterMs: 0 };
}

export async function rateLimit(
  key: string,
  maxAttempts: number,
  windowMs: number
): Promise<RateLimitResult> {
  return rateLimitMemory(key, maxAttempts, windowMs);
}

// ═══════════════════════════════════════════════════════════════
// SEC-VICTORY (H-3) — عدّ الإخفاقات وحدها للدخول:
// نمط fail-only counting: الدخول الناجح لا يستهلك حداً (يتسامح مع CGNAT
// الجزائري حيث يتشارك عشرات المستخدمين IP واحداً، ومع بيئات الاختبار)،
// بينما يُحظر من يتجاوز 20 إخفاقاً/15 دقيقة (يوقف رشّ كلمات المرور).
// ═══════════════════════════════════════════════════════════════

/** فحص بلا استهلاك — هل تجاوز المفتاح الحد داخل النافذة؟ */
export async function isRateLimited(
  key: string,
  maxAttempts: number,
  windowMs: number
): Promise<boolean> {
  if (key.includes(RL_BYPASS_IP)) return false;
  const now = Date.now();
  const entry = memoryStore.get(key);
  if (!entry) return false;
  const live = entry.timestamps.filter((t) => now - t < windowMs);
  return live.length >= maxAttempts;
}

/** تسجيل محاولة فاشلة نحو مفتاح (بلا رد — تسجيل فقط) */
export function recordRateFailure(
  key: string,
  windowMs: number = 15 * 60 * 1000
): void {
  const now = Date.now();
  const entry = memoryStore.get(key) ?? { timestamps: [] };
  entry.timestamps = entry.timestamps.filter((t) => now - t < windowMs);
  entry.timestamps.push(now);
  memoryStore.set(key, entry);
}

/** رشّ الدخول: 20 إخفاقاً / 15 دقيقة / IP (SEC-VICTORY H-3) */
export const LOGIN_FAIL_KEY = (ip: string) => `login-fail:${ip}`;
export const LOGIN_FAIL_MAX = 20;
export const LOGIN_FAIL_WINDOW_MS = 15 * 60 * 1000;

// ──── المحدِّدات الجاهزة (نفس حدود النسخة القديمة) ────

/** تسجيل الدخول: 5 محاولات / 15 دقيقة / IP */
export async function checkLoginRateLimit(ip: string): Promise<RateLimitResult> {
  return rateLimit(`login:${ip}`, 5, 15 * 60 * 1000);
}

/** إنشاء حساب: 3 محاولات / ساعة / IP */
export async function checkRegisterRateLimit(ip: string): Promise<RateLimitResult> {
  return rateLimit(`register:${ip}`, 3, 60 * 60 * 1000);
}

/** الدفع: 10 / دقيقة / مستخدم */
export async function checkPaymentRateLimit(userId: string): Promise<RateLimitResult> {
  return rateLimit(`payment:${userId}`, 10, 60 * 1000);
}

/** المحفظة: 20 / دقيقة / مستخدم */
export async function checkWalletRateLimit(userId: string): Promise<RateLimitResult> {
  return rateLimit(`wallet:${userId}`, 20, 60 * 1000);
}

/** عام: 60 / دقيقة / IP */
export async function checkGeneralRateLimit(ip: string): Promise<RateLimitResult> {
  return rateLimit(`general:${ip}`, 60, 60 * 1000);
}

/** إنشاء (حجوزات/نزاعات/مراجعات): 20 / دقيقة / IP */
export async function checkCreateRateLimit(ip: string): Promise<RateLimitResult> {
  return rateLimit(`create:${ip}`, 20, 60 * 1000);
}

/** عمليات الضمان: 10 / دقيقة / مستخدم */
export async function checkEscrowRateLimit(userId: string): Promise<RateLimitResult> {
  return rateLimit(`escrow:${userId}`, 10, 60 * 1000);
}

/** تقديم طلبات التوثيق: 3 / ساعة / مستخدم */
export async function checkVerificationSubmitRateLimit(userId: string): Promise<RateLimitResult> {
  return rateLimit(`verification-submit:${userId}`, 3, 60 * 60 * 1000);
}

/** تصويت التوثيق: 30 / دقيقة / مستخدم */
export async function checkVerificationVoteRateLimit(userId: string): Promise<RateLimitResult> {
  return rateLimit(`verification-vote:${userId}`, 30, 60 * 1000);
}

/** تعديلات المدير (أدوار/مستخدمين): 30 / دقيقة / مدير */
export async function checkAdminMutationRateLimit(userId: string): Promise<RateLimitResult> {
  return rateLimit(`admin-mutation:${userId}`, 30, 60 * 1000);
}

/** استعادة كلمة المرور: 3 / ساعة / بريد */
export async function checkForgotPasswordRateLimit(email: string): Promise<RateLimitResult> {
  return rateLimit(`forgotpw:${email.toLowerCase()}`, 3, 60 * 60 * 1000);
}

/** تصدير البيانات الشخصية (F4 — القانون 18-07): 5 / ساعة / مستخدم */
export async function checkProfileExportRateLimit(userId: string): Promise<RateLimitResult> {
  return rateLimit(`profile-export:${userId}`, 5, 60 * 60 * 1000);
}

/** حذف/إخفاء الحساب الشخصي (F4 — القانون 18-07): 3 / ساعة / مستخدم */
export async function checkProfileDeleteRateLimit(userId: string): Promise<RateLimitResult> {
  return rateLimit(`profile-delete:${userId}`, 3, 60 * 60 * 1000);
}

/** استخراج عنوان IP العميل.
 * M-11 fix: كان يأخذ أول قيمة في X-Forwarded-For — قابل للتزوير إذا
 * انكشف التطبيق مباشرة (العميل يرسل رأساً مزوّراً فيُحدَّد المعدّل
 * بذيله). القاعدة الصحيحة خلف بروكسي موثوق واحد: أخذ **آخر** مدخل
 * (أقرب بروكسي إلينا هو من كتبه — Caddy يضع remote_host الحقيقي)،
 * ثم x-real-ip (يضبطه Caddy أيضاً)، ثم الأمان الصامت. */
export function getClientIp(request: Request): string {
  if (isRateLimitBypassed(request)) return RL_BYPASS_IP;
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return (
    request.headers.get("x-real-ip") ||
    "unknown"
  );
}
