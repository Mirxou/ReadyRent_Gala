// ═══════════════════════════════════════════════════════════════
// STANDARD.Rent — In-Memory Rate Limiter (سيادي، بلا Redis)
// منقول من lib/rate-limiter.ts القديم مع إسقاط طبقة Redis —
// التخزين المحلي للذاكرة يكفي لنسخة التطوير أحادية النسخة.
// نفس أسماء الدوال القديمة كي تُنقل المسارات القديمة حرفيًا.
// ═══════════════════════════════════════════════════════════════

interface RateLimitResult {
  allowed: boolean;
  retryAfterMs: number;
}

interface RateLimitEntry {
  timestamps: number[];
}

const memoryStore = new Map<string, RateLimitEntry>();

// تنظيف دوري يمنع تضخّم الذاكرة
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;
if (typeof setInterval !== "undefined") {
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of memoryStore.entries()) {
      entry.timestamps = entry.timestamps.filter((t) => now - t < 3600000);
      if (entry.timestamps.length === 0) memoryStore.delete(key);
    }
  }, CLEANUP_INTERVAL_MS);
  if (typeof timer === "object" && "unref" in timer) {
    (timer as { unref: () => void }).unref();
  }
}

/** نافذة منزلقة بالطوابع الزمنية — ذرية داخل العملية */
function rateLimitMemory(
  key: string,
  maxAttempts: number,
  windowMs: number
): RateLimitResult {
  const now = Date.now();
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

/** استخراج عنوان IP العميل */
export function getClientIp(request: Request): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown"
  );
}
