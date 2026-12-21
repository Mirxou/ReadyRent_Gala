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

const checks: CheckResult[] = [];

function checkEnv(name: string, severity: Severity, description: string): void {
  const value = process.env[name];
  if (!value || value.trim() === '') {
    checks.push({ name, severity, message: `${description} — env var ${name} is missing or empty` });
  }
}

/**
 * Run all critical env-var checks. Returns the list of failures.
 * Fatal failures should cause the app to refuse to start.
 */
export function runStartupChecks(): { fatal: CheckResult[]; warnings: CheckResult[] } {
  checks.length = 0;

  // ─── FATAL: app cannot safely operate without these ───
  // NEXTAUTH_SECRET: سر NextAuth.js-compatible — لا تدخل في خوارزمية الجلسة
  // (جلساتنا رموز عشوائية معتمة مخزّنة في قاعدة البيانات كما في استراتيجية
  // database الرسمية لـ v4)، لكن الفحص يبقى fail-fast لمطابقة عقد بيئة
  // الإنتاج (Auth.js نفسه يرمي بلا سر في الإنتاج).
  checkEnv('NEXTAUTH_SECRET', 'fatal', 'Required in production — NextAuth.js-compatible secret (Auth.js throws without it)');
  checkEnv('DATABASE_URL', 'fatal', 'Prisma database connection string');

  // CHARGILY_API_KEY: fatal in PRODUCTION only. In dev/test the payment layer
  // gracefully degrades to wallet fallback by design (see lib/chargily.ts —
  // «CHARGILY_API_KEY غائب → السداد يتحول للمحفظة»), and a fake key would
  // actually *break* that fallback by attempting real API calls. Production
  // env must still supply the real key (fail-fast is preserved there).
  const isProduction = process.env.NODE_ENV === 'production';
  checkEnv(
    'CHARGILY_API_KEY',
    isProduction ? 'fatal' : 'warn',
    isProduction
      ? 'Chargily Pay API key — required for webhook signature verification'
      : 'Chargily Pay API key absent — payment checkout falls back to wallet (expected dev behavior)'
  );

  // ─── WARN: app runs but features are degraded ───
  checkEnv('RESEND_API_KEY', 'warn', 'Resend transactional email service — password reset + welcome emails will be disabled');
  checkEnv('CLOUDINARY_CLOUD_NAME', 'warn', 'Cloudinary cloud name — image uploads will fail');
  checkEnv('CLOUDINARY_API_KEY', 'warn', 'Cloudinary API key — image uploads will fail');
  checkEnv('CLOUDINARY_API_SECRET', 'warn', 'Cloudinary API secret — image uploads will fail');
  checkEnv('NEXT_PUBLIC_APP_URL', 'warn', 'Public app URL — password reset email links will be relative');
  checkEnv('NEXT_PUBLIC_BASE_URL', 'warn', 'Public base URL — sitemap/OG metadata will use fallback');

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
