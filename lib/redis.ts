// ═══════════════════════════════════════════════════════════════
// STANDARD.Rent — Redis Client (P0 Production Fix)
// Replaces in-memory Map for distributed rate limiting
// Uses ioredis with connection pooling and graceful degradation
// ═══════════════════════════════════════════════════════════════

import Redis from 'ioredis';

const globalForRedis = globalThis as unknown as { redis: Redis | null };

function createRedisClient(): Redis {
  const url = process.env.REDIS_URL || process.env.UPSTASH_REDIS_URL || 'redis://localhost:6379';

  const client = new Redis(url, {
    maxRetriesPerRequest: 3,
    retryStrategy: (times) => {
      if (times > 3) return null; // Stop retrying
      return Math.min(times * 200, 2000);
    },
    lazyConnect: true,
    enableReadyCheck: true,
    // Connection pool settings
    family: 4,
    keepAlive: 30000,
  });

  client.on('error', (err) => {
    console.error('[Redis] Connection error:', err.message);
  });

  client.on('connect', () => {
    console.warn('[Redis] Connected');
  });

  return client;
}

export function getRedisClient(): Redis {
  if (!globalForRedis.redis) {
    globalForRedis.redis = createRedisClient();
  }
  return globalForRedis.redis;
}

// Initialize connection on module load (non-blocking)
if (process.env.NODE_ENV !== 'test') {
  getRedisClient().connect().catch(() => {
    // Silently fail — rate limiter will degrade to in-memory if Redis unavailable
  });
}

// Graceful shutdown
if (typeof process !== 'undefined') {
  const shutdown = async () => {
    if (globalForRedis.redis) {
      await globalForRedis.redis.quit();
      globalForRedis.redis = null;
    }
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}