/**
 * Multi-tier client-side cache (Memory -> localStorage -> Cache API)
 * for instant tab switching, smooth navigation, and offline resilience.
 *
 * Security rule: Only cache non-sensitive catalog/UI data and user view-frequency counts.
 * Never store auth tokens, private messages, passwords, or payment secrets here.
 */

import type { AppView } from '../types/models';

const CACHE_PREFIX = 'vv_cache_v2:';
const API_CACHE_NAME = 'vv-api-cache-v1';
const TASK_FREQ_KEY = 'vv_frequent_tasks_v1';

interface CacheEnvelope<T> {
  ts: number;
  ttlMs: number;
  data: T;
}

const memoryStore = new Map<string, CacheEnvelope<unknown>>();

export function getCachedData<T>(key: string): { data: T; isStale: boolean } | null {
  const now = Date.now();
  const mem = memoryStore.get(key);
  if (mem) {
    return { data: mem.data as T, isStale: now - mem.ts > mem.ttlMs };
  }
  try {
    const raw = window.localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope<T>;
    if (!parsed || typeof parsed.ts !== 'number') return null;
    memoryStore.set(key, parsed as CacheEnvelope<unknown>);
    return { data: parsed.data, isStale: now - parsed.ts > parsed.ttlMs };
  } catch {
    return null;
  }
}

export function setCachedData<T>(key: string, data: T, ttlMs = 60_000): void {
  const envelope: CacheEnvelope<T> = {
    ts: Date.now(),
    ttlMs,
    data,
  };
  memoryStore.set(key, envelope as CacheEnvelope<unknown>);

  try {
    window.localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(envelope));
  } catch {
    // Storage quota exceeded — evict oldest vv_cache_v2 entries gracefully
    evictOldCacheEntries();
  }

  // Mirror non-sensitive JSON into the browser Cache API asynchronously for fast reloads
  if (typeof caches !== 'undefined') {
    void caches
      .open(API_CACHE_NAME)
      .then((cache) => {
        const syntheticUrl = new URL(`/__vv_cache/${encodeURIComponent(key)}`, window.location.origin).toString();
        const response = new Response(JSON.stringify(envelope), {
          headers: { 'Content-Type': 'application/json' },
        });
        return cache.put(syntheticUrl, response);
      })
      .catch(() => undefined);
  }
}

export function invalidateClientCache(prefix?: string): void {
  if (!prefix) {
    memoryStore.clear();
  } else {
    for (const k of memoryStore.keys()) {
      if (k.startsWith(prefix)) memoryStore.delete(k);
    }
  }
  try {
    const keysToDelete: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith(CACHE_PREFIX)) continue;
      if (!prefix || k.slice(CACHE_PREFIX.length).startsWith(prefix)) {
        keysToDelete.push(k);
      }
    }
    for (const k of keysToDelete) window.localStorage.removeItem(k);
  } catch {
    // ignore
  }
}

function evictOldCacheEntries(): void {
  try {
    const entries: { key: string; ts: number }[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith(CACHE_PREFIX)) continue;
      try {
        const parsed = JSON.parse(window.localStorage.getItem(k) || '{}') as { ts?: number };
        entries.push({ key: k, ts: parsed.ts || 0 });
      } catch {
        window.localStorage.removeItem(k);
      }
    }
    entries.sort((a, b) => a.ts - b.ts);
    for (const item of entries.slice(0, Math.ceil(entries.length / 2))) {
      window.localStorage.removeItem(item.key);
    }
  } catch {
    // ignore
  }
}

/**
 * Stale-while-revalidate fetcher: returns cached data instantly when fresh,
 * deduplicates concurrent identical requests, and updates cache files transparently.
 */
const inflightRequests = new Map<string, Promise<unknown>>();

export async function cachedFetch<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttlMs = 60_000,
  forceFresh = false
): Promise<T> {
  if (!forceFresh) {
    const hit = getCachedData<T>(key);
    if (hit && !hit.isStale) {
      return hit.data;
    }
    if (hit && hit.isStale) {
      // Return instant cached value and refresh silently in the background
      if (!inflightRequests.has(key)) {
        const bg = fetcher()
          .then((fresh) => {
            setCachedData(key, fresh, ttlMs);
            return fresh;
          })
          .catch(() => hit.data)
          .finally(() => {
            inflightRequests.delete(key);
          });
        inflightRequests.set(key, bg);
      }
      return hit.data;
    }
  }

  const existing = inflightRequests.get(key);
  if (existing) {
    return existing as Promise<T>;
  }

  const promise = fetcher()
    .then((data) => {
      setCachedData(key, data, ttlMs);
      return data;
    })
    .finally(() => {
      inflightRequests.delete(key);
    });
  inflightRequests.set(key, promise);
  return promise;
}

// ---------------------------------------------------------------------------
// Frequent Tasks Tracker (persisted locally for personalized quick actions)
// ---------------------------------------------------------------------------
export interface TaskUsageMap {
  [viewId: string]: {
    count: number;
    lastUsed: number;
  };
}

export function recordFrequentTask(viewId: AppView): void {
  try {
    const raw = window.localStorage.getItem(TASK_FREQ_KEY);
    const map: TaskUsageMap = raw ? (JSON.parse(raw) as TaskUsageMap) : {};
    const prev = map[viewId] || { count: 0, lastUsed: 0 };
    map[viewId] = { count: prev.count + 1, lastUsed: Date.now() };
    window.localStorage.setItem(TASK_FREQ_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export function getFrequentTaskCounts(): TaskUsageMap {
  try {
    const raw = window.localStorage.getItem(TASK_FREQ_KEY);
    return raw ? (JSON.parse(raw) as TaskUsageMap) : {};
  } catch {
    return {};
  }
}
