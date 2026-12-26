import fs from 'node:fs';
import path from 'node:path';
import { STORAGE_ROOT, ensureStorageDirs } from '../storageStore.ts';

/**
 * Persistent file-backed cache for frequent public catalog reads.
 * Complements Upstash Redis / in-memory cache so warm catalog payloads survive
 * server restarts and serve instantly without recomputing or sorting records.
 *
 * Security rule: ONLY store non-sensitive public catalog data here.
 * Never write auth tokens, private messages, PII, or signed URLs to cache files.
 */

export const CACHE_DIR = path.resolve(STORAGE_ROOT, 'cache');

interface FileCacheEnvelope<T> {
  key: string;
  cachedAt: number;
  expiresAt: number;
  etag: string;
  data: T;
}

const memMirror = new Map<string, FileCacheEnvelope<unknown>>();
let cacheDirReady = false;

function ensureCacheDir(): void {
  if (cacheDirReady) return;
  ensureStorageDirs();
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  cacheDirReady = true;
}

function keyToFileName(key: string): string {
  const safe = key.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 120);
  if (!safe || safe.includes('..')) {
    throw new Error('Invalid cache key');
  }
  return path.resolve(CACHE_DIR, `${safe}.cache.json`);
}

function computeWeakEtag(serialized: string): string {
  // Fast deterministic FNV-1a 32-bit hash for HTTP ETag / 304 checks
  let hash = 0x811c9dc5;
  for (let i = 0; i < serialized.length; i++) {
    hash ^= serialized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `W/"${(hash >>> 0).toString(16)}-${serialized.length.toString(16)}"`;
}

export function readFileCache<T>(key: string): { data: T; etag: string } | null {
  const now = Date.now();
  const mem = memMirror.get(key);
  if (mem) {
    if (now <= mem.expiresAt) {
      return { data: mem.data as T, etag: mem.etag };
    }
    memMirror.delete(key);
  }

  try {
    ensureCacheDir();
    const target = keyToFileName(key);
    if (!fs.existsSync(target)) return null;
    const raw = fs.readFileSync(target, 'utf8');
    const parsed = JSON.parse(raw) as FileCacheEnvelope<T>;
    if (!parsed || typeof parsed.expiresAt !== 'number' || now > parsed.expiresAt) {
      fs.unlink(target, () => undefined);
      return null;
    }
    memMirror.set(key, parsed as FileCacheEnvelope<unknown>);
    return { data: parsed.data, etag: parsed.etag };
  } catch {
    return null;
  }
}

export function writeFileCache<T>(key: string, data: T, ttlSeconds = 120): { etag: string } {
  const safeTtl = Math.max(5, Math.min(86_400, Math.round(ttlSeconds)));
  const serializedData = JSON.stringify(data);
  const etag = computeWeakEtag(serializedData);
  const now = Date.now();
  const envelope: FileCacheEnvelope<T> = {
    key,
    cachedAt: now,
    expiresAt: now + safeTtl * 1000,
    etag,
    data,
  };
  memMirror.set(key, envelope as FileCacheEnvelope<unknown>);

  try {
    ensureCacheDir();
    const target = keyToFileName(key);
    const tmp = `${target}.tmp.${process.pid}.${now}`;
    fs.writeFile(tmp, JSON.stringify(envelope), { encoding: 'utf8', mode: 0o600 }, (err) => {
      if (err) {
        fs.unlink(tmp, () => undefined);
        return;
      }
      fs.rename(tmp, target, () => undefined);
    });
  } catch {
    // Cache persistence failures never block responses
  }
  return { etag };
}

export function deleteFileCache(key: string): void {
  memMirror.delete(key);
  try {
    ensureCacheDir();
    const target = keyToFileName(key);
    fs.unlink(target, () => undefined);
  } catch {
    // ignore missing cache file
  }
}

export function clearFileCacheByPrefix(prefix: string): void {
  for (const k of memMirror.keys()) {
    if (k.startsWith(prefix)) memMirror.delete(k);
  }
  try {
    ensureCacheDir();
    const safePrefix = prefix.replace(/[^a-zA-Z0-9_.-]/g, '_');
    for (const file of fs.readdirSync(CACHE_DIR)) {
      if (file.startsWith(safePrefix) && file.endsWith('.cache.json')) {
        fs.unlink(path.resolve(CACHE_DIR, file), () => undefined);
      }
    }
  } catch {
    // ignore
  }
}

export function getFileCacheCount(): number {
  return memMirror.size;
}

// Periodically sweep expired cache entries from memory and disk
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of memMirror.entries()) {
    if (now > v.expiresAt) memMirror.delete(k);
  }
  try {
    if (!fs.existsSync(CACHE_DIR)) return;
    for (const file of fs.readdirSync(CACHE_DIR)) {
      if (!file.endsWith('.cache.json')) continue;
      const full = path.resolve(CACHE_DIR, file);
      try {
        const parsed = JSON.parse(fs.readFileSync(full, 'utf8')) as { expiresAt?: number };
        if (!parsed.expiresAt || now > parsed.expiresAt) {
          fs.unlink(full, () => undefined);
        }
      } catch {
        fs.unlink(full, () => undefined);
      }
    }
  } catch {
    // ignore sweep error
  }
}, 5 * 60_000).unref();
