// ═══════════════════════════════════════════════════════════════
// STANDARD.Rent — Idempotency Keys for Financial Operations
// P0 Fix: Prevents duplicate charges, refunds, payouts via
// idempotency key stored in Redis with TTL
// ═══════════════════════════════════════════════════════════════

import { getRedisClient } from './redis';

export interface IdempotencyResult {
  isDuplicate: boolean;
  cachedResponse?: Response;
}

/**
 * Check and store idempotency key.
 * Returns { isDuplicate: true, cachedResponse } if key exists,
 * otherwise stores the key and returns { isDuplicate: false }.
 */
export async function checkIdempotency(
  key: string,
  ttlSeconds = 24 * 60 * 60 // 24 hours default
): Promise<IdempotencyResult> {
  if (!key || key.length < 8) {
    // Invalid key — treat as no idempotency (allow request)
    return { isDuplicate: false };
  }

  const redisKey = `idempotency:${key}`;

  try {
    const redis = getRedisClient();
    
    // Try to set the key with NX (only if not exists) and EX (expiry)
    const result = await redis.set(redisKey, '1', 'EX', ttlSeconds, 'NX');
    
    if (result === 'OK') {
      // Key was set successfully — first request
      return { isDuplicate: false };
    }
    
    // Key already exists — duplicate request
    return { isDuplicate: true };
  } catch (error) {
    // Redis unavailable — degrade gracefully (allow request, log warning)
    console.warn('[Idempotency] Redis unavailable, allowing request:', (error as Error).message);
    return { isDuplicate: false };
  }
}

/**
 * Store the response for an idempotency key (for replaying on duplicate)
 * Note: This is a simplified version — in production you'd store the full response
 */
export async function storeIdempotencyResponse(
  key: string,
  response: Response,
  ttlSeconds = 24 * 60 * 60
): Promise<void> {
  if (!key || key.length < 8) return;

  const redisKey = `idempotency:${key}:response`;

  try {
    const redis = getRedisClient();
    // Clone response to read body
    const clonedResponse = response.clone();
    const body = await clonedResponse.text();
    const status = response.status;
    const headers: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      headers[key] = value;
    });

    await redis.set(redisKey, JSON.stringify({ status, headers, body }), 'EX', ttlSeconds);
  } catch (error) {
    console.warn('[Idempotency] Failed to store response:', (error as Error).message);
  }
}

/**
 * Get cached response for an idempotency key
 */
export async function getIdempotencyResponse(key: string): Promise<Response | null> {
  if (!key || key.length < 8) return null;

  const redisKey = `idempotency:${key}:response`;

  try {
    const redis = getRedisClient();
    const cached = await redis.get(redisKey);
    
    if (!cached) return null;

    const { status, headers, body } = JSON.parse(cached);
    return new Response(body, { status, headers });
  } catch (error) {
    console.warn('[Idempotency] Failed to get cached response:', (error as Error).message);
    return null;
  }
}

/**
 * Extract idempotency key from request headers
 * Standard header: Idempotency-Key
 */
export function extractIdempotencyKey(request: Request): string | null {
  return request.headers.get('Idempotency-Key') || request.headers.get('idempotency-key');
}

/**
 * Higher-order function to wrap an API handler with idempotency
 * Usage: export const POST = withIdempotency(async (request) => { ... })
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
export function withIdempotency(
  handler: (request: any, ...args: any[]) => Promise<any>,
  options: { ttlSeconds?: number; keyExtractor?: (request: any) => string | null } = {}
) {
  const { ttlSeconds = 24 * 60 * 60, keyExtractor = extractIdempotencyKey } = options;

  return async (request: any, ...args: any[]): Promise<any> => {
    const key = keyExtractor(request);
    
    if (!key) {
      // No idempotency key provided — proceed without idempotency
      return handler(request, ...args);
    }

    // Check if duplicate
    const result = await checkIdempotency(key, ttlSeconds);
    
    if (result.isDuplicate) {
      // Try to return cached response
      const cachedResponse = await getIdempotencyResponse(key);
      if (cachedResponse) {
        return cachedResponse;
      }
      
      // No cached response but key exists — return 409 Conflict
      return new Response(
        JSON.stringify({
          success: false,
          dignity_preserved: true,
          message_ar: 'طلب مكرر — هذه العملية قيد المعالجة',
          message_en: 'Duplicate request — this operation is already being processed',
          code: 'IDEMPOTENCY_CONFLICT',
        }),
        { status: 409, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // First request — execute handler
    const response = await handler(request, ...args);
    
    // Store response for potential duplicates
    await storeIdempotencyResponse(key, response, ttlSeconds);
    
    return response;
  };
}