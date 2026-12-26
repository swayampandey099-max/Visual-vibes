/**
 * Upstash Redis REST adapter for cache-aside lookups and distributed rate limiting.
 *
 * Uses standard fetch against the Upstash REST API (zero extra dependencies).
 * When UPSTASH_REDIS_REST_URL or UPSTASH_REDIS_REST_TOKEN are unset or temporarily
 * unreachable, all operations gracefully fall back to process memory so Redis is
 * never a single point of failure.
 *
 * NOTE: Never store private messages, auth tokens, or sensitive PII in shared cache keys.
 */

export interface CacheClient {
  readonly mode: 'upstash-rest' | 'memory-fallback';
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  checkRateLimit(
    key: string,
    maxRequests: number,
    windowSeconds: number
  ): Promise<{ allowed: boolean; remaining: number }>;
}

const REDIS_URL = (process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || '';
const isRedisConfigured = Boolean(REDIS_URL && REDIS_TOKEN);

interface MemoryEntry {
  value: string;
  expiresAt: number;
}

interface MemoryRateEntry {
  count: number;
  resetAt: number;
}

const memCache = new Map<string, MemoryEntry>();
const memRates = new Map<string, MemoryRateEntry>();

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of memCache.entries()) {
    if (now > v.expiresAt) memCache.delete(k);
  }
  for (const [k, v] of memRates.entries()) {
    if (now > v.resetAt) memRates.delete(k);
  }
}, 60_000).unref();

async function upstashCommand<T = unknown>(command: (string | number)[]): Promise<T | null> {
  if (!isRedisConfigured) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const res = await fetch(REDIS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(command),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: T; error?: string };
    if (json.error) return null;
    return json.result ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export const redisCache: CacheClient = {
  mode: isRedisConfigured ? 'upstash-rest' : 'memory-fallback',

  async get<T>(key: string): Promise<T | null> {
    if (isRedisConfigured) {
      const remote = await upstashCommand<string | null>(['GET', key]);
      if (typeof remote === 'string') {
        try {
          return JSON.parse(remote) as T;
        } catch {
          return null;
        }
      }
      if (remote === null) return null;
    }

    const local = memCache.get(key);
    if (!local) return null;
    if (Date.now() > local.expiresAt) {
      memCache.delete(key);
      return null;
    }
    try {
      return JSON.parse(local.value) as T;
    } catch {
      return null;
    }
  },

  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    const safeTtl = Math.max(1, Math.min(86_400, Math.round(ttlSeconds)));
    const serialized = JSON.stringify(value);
    if (isRedisConfigured) {
      await upstashCommand(['SET', key, serialized, 'EX', safeTtl]);
    }
    memCache.set(key, {
      value: serialized,
      expiresAt: Date.now() + safeTtl * 1000,
    });
  },

  async del(key: string): Promise<void> {
    if (isRedisConfigured) {
      await upstashCommand(['DEL', key]);
    }
    memCache.delete(key);
  },

  async checkRateLimit(
    key: string,
    maxRequests: number,
    windowSeconds: number
  ): Promise<{ allowed: boolean; remaining: number }> {
    const safeWindow = Math.max(1, Math.round(windowSeconds));
    if (isRedisConfigured) {
      const redisKey = `vv:rl:${key}`;
      const count = await upstashCommand<number>(['INCR', redisKey]);
      if (typeof count === 'number') {
        if (count === 1) {
          await upstashCommand(['EXPIRE', redisKey, safeWindow]);
        }
        return {
          allowed: count <= maxRequests,
          remaining: Math.max(0, maxRequests - count),
        };
      }
    }

    const now = Date.now();
    const existing = memRates.get(key);
    if (!existing || now > existing.resetAt) {
      memRates.set(key, { count: 1, resetAt: now + safeWindow * 1000 });
      return { allowed: true, remaining: Math.max(0, maxRequests - 1) };
    }
    existing.count += 1;
    return {
      allowed: existing.count <= maxRequests,
      remaining: Math.max(0, maxRequests - existing.count),
    };
  },
};
