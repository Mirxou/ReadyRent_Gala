// ═══════════════════════════════════════════════════════════════
// STANDARD.Rent — Distributed Rate Limiter (Redis + In-Memory Fallback)
// P0 Fix: Replaces in-memory Map with Redis for multi-instance deployments
// Gracefully degrades to in-memory if Redis unavailable
// ═══════════════════════════════════════════════════════════════

import { getRedisClient } from './redis';

// ═══════════════════════════════════════════════════════════════
// In-Memory Fallback Store (dev + Redis failure)
// ═══════════════════════════════════════════════════════════════

interface RateLimitEntry {
  timestamps: number[];
}

const memoryStore = new Map<string, RateLimitEntry>();

// Cleanup old entries every 5 minutes to prevent memory leaks
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;
if (typeof setInterval !== 'undefined') {
  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of memoryStore.entries()) {
      entry.timestamps = entry.timestamps.filter(t => now - t < 3600000); // 1 hour
      if (entry.timestamps.length === 0) memoryStore.delete(key);
    }
  }, CLEANUP_INTERVAL_MS);
}

// ═══════════════════════════════════════════════════════════════
// Redis-backed Rate Limiter (sliding window using sorted sets)
// ═══════════════════════════════════════════════════════════════

interface RateLimitResult {
  allowed: boolean;
  retryAfterMs: number;
}

let redisUnavailable = false;
let redisWarned = false;

async function rateLimitRedis(
  key: string,
  maxAttempts: number,
  windowMs: number
): Promise<RateLimitResult> {
  const now = Date.now();
  const windowSec = Math.ceil(windowMs / 1000);
  const redisKey = `ratelimit:${key}`;

  try {
    const redis = getRedisClient();

    // Use a pipeline for atomicity
    const pipeline = redis.pipeline();

    // Remove expired entries (older than window)
    pipeline.zremrangebyscore(redisKey, 0, now - windowMs);

    // Count current entries in window
    pipeline.zcard(redisKey);

    // Add current request with timestamp as score
    pipeline.zadd(redisKey, now, `${now}-${Math.random()}`);

    // Set expiry on the key (window + buffer)
    pipeline.expire(redisKey, windowSec + 60);

    const results = await pipeline.exec();

    if (!results) {
      throw new Error('Redis pipeline returned null');
    }

    // results[1] is zcard count
    const currentCount = (results[1][1] as number) ?? 0;

    if (currentCount >= maxAttempts) {
      // Get oldest entry to calculate retry-after
      const oldest = await redis.zrange(redisKey, 0, 0, 'WITHSCORES');
      const oldestTimestamp = oldest.length >= 2 ? parseInt(oldest[1], 10) : now;
      const retryAfterMs = Math.max(0, oldestTimestamp + windowMs - now);
      return { allowed: false, retryAfterMs };
    }

    redisUnavailable = false;
    return { allowed: true, retryAfterMs: 0 };
  } catch (error) {
    if (!redisUnavailable) {
      redisUnavailable = true;
      console.warn('[RateLimit] Redis unavailable, falling back to in-memory:', (error as Error).message);
    }
    // Fall through to in-memory
    return rateLimitMemory(key, maxAttempts, windowMs);
  }
}

// ═══════════════════════════════════════════════════════════════
// In-Memory Rate Limiter (fallback)
// ═══════════════════════════════════════════════════════════════

function rateLimitMemory(
  key: string,
  maxAttempts: number,
  windowMs: number
): RateLimitResult {
  const now = Date.now();

  let entry = memoryStore.get(key);
  if (!entry) {
    entry = { timestamps: [] };
    memoryStore.set(key, entry);
  }

  // Remove timestamps outside the window
  entry.timestamps = entry.timestamps.filter(t => now - t < windowMs);

  if (entry.timestamps.length >= maxAttempts) {
    const oldest = entry.timestamps[0];
    const retryAfterMs = oldest + windowMs - now;
    return { allowed: false, retryAfterMs: Math.max(0, retryAfterMs) };
  }

  entry.timestamps.push(now);
  return { allowed: true, retryAfterMs: 0 };
}

// ═══════════════════════════════════════════════════════════════
// Unified Rate Limit Function (Redis first, memory fallback)
// ═══════════════════════════════════════════════════════════════

export async function rateLimit(
  key: string,
  maxAttempts: number,
  windowMs: number
): Promise<RateLimitResult> {
  // In development without Redis URL, use memory directly to avoid connection attempts
  if (process.env.NODE_ENV === 'development' && !process.env.REDIS_URL && !process.env.UPSTASH_REDIS_URL) {
    return rateLimitMemory(key, maxAttempts, windowMs);
  }

  return rateLimitRedis(key, maxAttempts, windowMs);
}

// ═══════════════════════════════════════════════════════════════
// Pre-configured limiters (async now)
// ═══════════════════════════════════════════════════════════════

/** Login: 5 attempts per 15 minutes per IP */
export async function checkLoginRateLimit(ip: string): Promise<RateLimitResult> {
  return rateLimit(`login:${ip}`, 5, 15 * 60 * 1000);
}

/** Register: 3 attempts per 60 minutes per IP */
export async function checkRegisterRateLimit(ip: string): Promise<RateLimitResult> {
  return rateLimit(`register:${ip}`, 3, 60 * 60 * 1000);
}

/** Payment: 10 per minute per userId */
export async function checkPaymentRateLimit(userId: string): Promise<RateLimitResult> {
  return rateLimit(`payment:${userId}`, 10, 60 * 1000);
}

/** Wallet: 20 per minute per userId */
export async function checkWalletRateLimit(userId: string): Promise<RateLimitResult> {
  return rateLimit(`wallet:${userId}`, 20, 60 * 1000);
}

/** General API: 60 per minute per IP */
export async function checkGeneralRateLimit(ip: string): Promise<RateLimitResult> {
  return rateLimit(`general:${ip}`, 60, 60 * 1000);
}

/** SMS: 3 per hour per IP (SMS bombing prevention) */
export async function checkSmsRateLimit(ip: string): Promise<RateLimitResult> {
  return rateLimit(`sms:${ip}`, 3, 60 * 60 * 1000);
}

/** Create (bookings, disputes, reviews): 20 per minute per IP */
export async function checkCreateRateLimit(ip: string): Promise<RateLimitResult> {
  return rateLimit(`create:${ip}`, 20, 60 * 1000);
}

/** Contact form: 3 per hour per IP (spam prevention) */
export async function checkContactRateLimit(ip: string): Promise<RateLimitResult> {
  return rateLimit(`contact:${ip}`, 3, 60 * 60 * 1000);
}

// ──── P1 fix: pre-configured limiters for previously-unprotected endpoints ────

/**
 * Escrow operations (release/refund): 10 per minute per user
 * Protects against compromised-admin mass-drain attempts.
 */
export async function checkEscrowRateLimit(userId: string): Promise<RateLimitResult> {
  return rateLimit(`escrow:${userId}`, 10, 60 * 1000);
}

/**
 * Verification submissions (face photo 5MB base64): 3 per hour per user
 * Prevents DB-growth DoS via repeated 5MB photo submissions.
 */
export async function checkVerificationSubmitRateLimit(userId: string): Promise<RateLimitResult> {
  return rateLimit(`verification-submit:${userId}`, 3, 60 * 60 * 1000);
}

/**
 * Verification votes: 30 per minute per user (community review queue)
 * Allows active participation but blocks automated mass-voting.
 */
export async function checkVerificationVoteRateLimit(userId: string): Promise<RateLimitResult> {
  return rateLimit(`verification-vote:${userId}`, 30, 60 * 1000);
}

/**
 * Admin mutations (role change, user update, etc.): 30 per minute per admin
 * Slows down a compromised-admin mass-escalation attempt.
 */
export async function checkAdminMutationRateLimit(userId: string): Promise<RateLimitResult> {
  return rateLimit(`admin-mutation:${userId}`, 30, 60 * 1000);
}

/**
 * Per-email rate limit for forgot-password (P2-33 fix).
 * 3 requests per hour per email — prevents an attacker with multiple IPs
 * from spamming a single victim with reset emails.
 */
export async function checkForgotPasswordRateLimit(email: string): Promise<RateLimitResult> {
  // Normalize to lowercase so attackers can't bypass via case variation
  return rateLimit(`forgotpw:${email.toLowerCase()}`, 3, 60 * 60 * 1000);
}

// ═══════════════════════════════════════════════════════════════
// Request body size limit (DoS prevention) — unchanged
// ═══════════════════════════════════════════════════════════════

export async function readValidatedBody(
  request: Request,
  maxBytes = 100_000
): Promise<{ text: string } | { error: true; status: 413; code: string; message_ar: string; message_en: string }> {
  const declaredLength = request.headers.get('content-length');
  if (declaredLength) {
    const n = parseInt(declaredLength, 10);
    if (Number.isFinite(n) && n > maxBytes) {
      return {
        error: true,
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
        message_ar: 'بيانات كبيرة جداً',
        message_en: 'Request body too large',
      };
    }
  }

  if (!request.body) {
    return { text: '' };
  }

  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let acc = '';
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return {
          error: true,
          status: 413,
          code: 'PAYLOAD_TOO_LARGE',
          message_ar: 'بيانات كبيرة جداً',
          message_en: 'Request body too large',
        };
      }
      acc += decoder.decode(value, { stream: true });
    }
    acc += decoder.decode();
  } finally {
    try { reader.releaseLock(); } catch { /* noop */ }
  }

  return { text: acc };
}

// ═══════════════════════════════════════════════════════════════
// IP extraction helper — unchanged
// ═══════════════════════════════════════════════════════════════

export function getClientIp(request: Request): string {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    'unknown'
  );
}