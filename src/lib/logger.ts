// ═══════════════════════════════════════════════════════════════
// STANDARD — Minimal Logger
// Structured logger — the API-wide standard since W29 (grep-verified:
// src/app/api/** has ZERO console.error; ~120 catch blocks migrated in
// one sweep, one line per failure via logger.error("<route>", msg, meta).
// kyc-vlm, trust-score, money-path notification + ensureContract catches
// were already on it. Do NOT reintroduce raw console.error in routes.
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

function shouldLog(level: LogLevel): boolean {
  return LOG_LEVELS[level] >= LOG_LEVELS[MIN_LEVEL as LogLevel];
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
    if (shouldLog('error')) {
      console.error(formatMessage('error', context, message, meta));
    }
  },

  warn(context: string, message: string, meta?: unknown) {
    if (shouldLog('warn')) {
      console.warn(formatMessage('warn', context, message, meta));
    }
  },

  info(context: string, message: string, meta?: unknown) {
    if (shouldLog('info')) {
      console.warn(formatMessage('info', context, message, meta));
    }
  },

  debug(context: string, message: string, meta?: unknown) {
    if (shouldLog('debug')) {
      // eslint-disable-next-line no-console
      console.log(formatMessage('debug', context, message, meta));
    }
  },

};
