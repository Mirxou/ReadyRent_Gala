// ═══════════════════════════════════════════════════════════════
// STANDARD — Startup Checks (P0 fix)
// Validates that critical env vars are set BEFORE the app accepts any request.
// If any required secret is missing, the app fails fast with a clear error
// instead of silently running in a degraded/forgeable state.
// ═══════════════════════════════════════════════════════════════

import { logger } from "./logger";

type Severity = 'fatal' | 'warn';

interface CheckResult {
  name: string;
  severity: Severity;
  message: string;
}

/** فحص نقي: يعيد النتيجة إن غاب المتغير، وإلا null — بلا حالة وحدة. */
function checkEnv(name: string, severity: Severity, description: string): CheckResult | null {
  const value = process.env[name];
  if (!value || value.trim() === '') {
    return { name, severity, message: `${description} — env var ${name} is missing or empty` };
  }
  return null;
}

/**
 * Run all critical env-var checks. Returns the list of failures.
 * Fatal failures should cause the app to refuse to start.
 */
export function runStartupChecks(): { fatal: CheckResult[]; warnings: CheckResult[] } {
  // مصفوفة محلية — بلا حالة وحدة عرضة للتراكم بالأخطاء
  const checks: CheckResult[] = [];

  // ─── FATAL: app cannot safely operate without these ───
  // NEXTAUTH_SECRET: سر NextAuth.js-compatible — لا تدخل في خوارزمية الجلسة
  // (جلساتنا رموز عشوائية معتمة مخزّنة في قاعدة البيانات كما في استراتيجية
  // database الرسمية لـ v4)، لكن الفحص يبقى fail-fast لمطابقة عقد بيئة
  // الإنتاج (Auth.js نفسه يرمي بلا سر في الإنتاج).
  { const r = checkEnv('NEXTAUTH_SECRET', 'fatal', 'Required in production — NextAuth.js-compatible secret (Auth.js throws without it)'); if (r) checks.push(r); }
  { const r = checkEnv('DATABASE_URL', 'fatal', 'Prisma database connection string'); if (r) checks.push(r); }

  // CHARGILY_API_KEY: fatal in PRODUCTION only. In dev/test the payment layer
  // gracefully degrades to wallet fallback by design (see lib/chargily.ts —
  // «CHARGILY_API_KEY غائب → السداد يتحول للمحفظة»), and a fake key would
  // actually *break* that fallback by attempting real API calls. Production
  // env must still supply the real key (fail-fast is preserved there).
  const isProduction = process.env.NODE_ENV === 'production';
  {
    const r = checkEnv(
      'CHARGILY_API_KEY',
      isProduction ? 'fatal' : 'warn',
      isProduction
        ? 'Chargily Pay API key — required for webhook signature verification'
        : 'Chargily Pay API key absent — payment checkout falls back to wallet (expected dev behavior)'
    );
    if (r) checks.push(r);
  }

  // ─── WARN: app runs but features are degraded ───
  { const r = checkEnv('RESEND_API_KEY', 'warn', 'Resend transactional email service — password reset + welcome emails will be disabled'); if (r) checks.push(r); }
  { const r = checkEnv('CLOUDINARY_CLOUD_NAME', 'warn', 'Cloudinary cloud name — image uploads will fail'); if (r) checks.push(r); }
  { const r = checkEnv('CLOUDINARY_API_KEY', 'warn', 'Cloudinary API key — image uploads will fail'); if (r) checks.push(r); }
  { const r = checkEnv('CLOUDINARY_API_SECRET', 'warn', 'Cloudinary API secret — image uploads will fail'); if (r) checks.push(r); }
  { const r = checkEnv('NEXT_PUBLIC_APP_URL', 'warn', 'Public app URL — password reset email links will be relative'); if (r) checks.push(r); }
  { const r = checkEnv('NEXT_PUBLIC_BASE_URL', 'warn', 'Public base URL — sitemap/OG metadata will use fallback'); if (r) checks.push(r); }

  // A-STATE (وثائق قيد معماري صريحة): حالة الدفاع ضد القوة الغاشمة
  // (قفل الدخول، تحقق OTP، تقييد الطفرات الإدارية) تعيش في خرائط
  // الذاكرة (rate-limiter/_otp-store) — تتصفر عند إعادة التشغيل ولا
  // تتشارك بين النسخ. النشر المعتمد حاوية مفردة (docker-compose.prod
  // بلا replicas) — أي توسّع أفقي مستقبلي يوجب ترحيل الحالة إلى
  // Prisma/Redis قبل إضافة نسخة ثانية، وإلا تُعطَّل الدفاعات صامتاً.
  checks.push({
    name: 'auth-state-single-instance',
    severity: 'warn',
    message: isProduction
      ? 'حالة المصادقة (قفل الدخول/OTP/تقييد الطفرات) في الذاكرة — النشر أحادي النسخة إلزامياً؛ التوسع الأفقي يتطلب ترحيلها إلى مخزن مشترك أولاً'
      : 'auth state is in-memory (dev) — documented single-instance constraint',
  });

  const fatal = checks.filter(c => c.severity === 'fatal');
  const warnings = checks.filter(c => c.severity === 'warn');

  // Log warnings but continue
  for (const w of warnings) {
    logger.warn('Startup', w.message);
  }

  // Fatal: log each one, then throw a single aggregate error
  if (fatal.length > 0) {
    for (const f of fatal) {
      logger.error('Startup', f.message);
    }
    throw new Error(
      `[STARTUP CHECK FAILED] ${fatal.length} fatal env var(s) missing:\n` +
      fatal.map(f => `  - ${f.name}: ${f.message}`).join('\n') +
      '\nSet these in your .env file before starting the app.'
    );
  }

  return { fatal, warnings };
}
