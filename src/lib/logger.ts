// ═══════════════════════════════════════════════════════════════
// STANDARD — Minimal Logger
// Structured logger — the API-wide standard since W29 (grep-verified:
// src/app/api/** has ZERO console.error; ~120 catch blocks migrated in
// one sweep, one line per failure via logger.error("<route>", msg, meta).
// kyc-vlm, trust-score, money-path notification + ensureContract catches
// were already on it. Do NOT reintroduce raw console.error in routes.
//
// PHASE-D1 — القائمة البيضاء التشغيلية (Observability):
// الإنتاج يكتم debug/info/warn العامة (لا ضجيج)، لكن السياقات
// التشغيلية (scheduler*, startup, webhook, money) يُسمح لها
// info/warn صراحةً — ملخصات المسوحات وتحذيرات الإقلاع هي
// التلسكوب الوحيد على نظام بلا منصة رصد خارجية بعد. المطابقة
// بالمقاطع (segments): `scheduler/late-sweep` تطابق `scheduler`
// و`api/payments/webhook` تطابق `webhook`.
// ═══════════════════════════════════════════════════════════════

const isDev = process.env.NODE_ENV !== 'production';

type LogLevel = 'error' | 'warn' | 'info' | 'debug';

const LOG_LEVELS: Record<LogLevel, number> = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 3,
};

const MIN_LEVEL = isDev ? 'debug' : 'error';

// ─── D1: جذور السياقات التشغيلية المسموحة في الإنتاج ───
// مطابقة مقطعية: أي مقطع من السياق (المفصول بـ/) يطابق جذرًا من
// هؤلاء يكفي. `Startup`/`startup` متكافئان (مقارنة غير حساسة للحالة).
const OPERATIONAL_CONTEXT_ROOTS = ['scheduler', 'startup', 'webhook', 'money'] as const;

/** هل السياق تشغيلي (يُسمح له warn/info في الإنتاج)؟ مطابقة مقاطع السياق. */
export function isOperationalContext(context: string): boolean {
  const segments = context.toLowerCase().split('/');
  return segments.some((seg) =>
    (OPERATIONAL_CONTEXT_ROOTS as readonly string[]).includes(seg)
  );
}

function shouldLog(level: LogLevel, context: string): boolean {
  if (LOG_LEVELS[level] >= LOG_LEVELS[MIN_LEVEL as LogLevel]) return true;
  // الإنتاج فقط: info/warn للسياقات التشغيلية تتجاوز عتبة error —
  // debug يظل مكتومًا دائمًا في الإنتاج (لا ضجيج استعلامات).
  if (!isDev && (level === 'info' || level === 'warn') && isOperationalContext(context)) {
    return true;
  }
  return false;
}

function formatMessage(level: LogLevel, context: string, message: string, meta?: unknown): string {
  const timestamp = new Date().toISOString();
  const prefix = `[${timestamp}] [${level.toUpperCase()}] [${context}]`;
  const metaStr = meta ? ` ${JSON.stringify(meta)}` : '';
  return `${prefix} ${message}${metaStr}`;
}

/** استخراج رسالة الخطأ من قيمة مجهولة — المصدر الوحيد لصيغة العرض في السجلات */
export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** مصنع إغلاق best-effort: `.catch(bestEffort("cleanup", "best-effort cleanup delete failed"))` */
export const bestEffort = (context: string, message: string) => (e: unknown) =>
  logger.error(context, message, { error: errorMessage(e) });

export const logger = {
  error(context: string, message: string, meta?: unknown) {
    if (shouldLog('error', context)) {
      console.error(formatMessage('error', context, message, meta));
    }
  },

  warn(context: string, message: string, meta?: unknown) {
    if (shouldLog('warn', context)) {
      console.warn(formatMessage('warn', context, message, meta));
    }
  },

  info(context: string, message: string, meta?: unknown) {
    if (shouldLog('info', context)) {
      console.warn(formatMessage('info', context, message, meta));
    }
  },

  debug(context: string, message: string, meta?: unknown) {
    if (shouldLog('debug', context)) {
      // eslint-disable-next-line no-console
      console.log(formatMessage('debug', context, message, meta));
    }
  },

};
