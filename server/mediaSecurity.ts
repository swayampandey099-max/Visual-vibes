import crypto from 'node:crypto';
import type { MediaCategory } from '../src/shared/mediaConfig.ts';
import {
  inspectMediaSignature,
  type MediaSignatureCheckResult,
} from '../src/shared/mediaSecurityCore.ts';

export type SignatureCheckResult = MediaSignatureCheckResult;

export function inspectFileSignature(
  header: Buffer,
  expectedCategory: MediaCategory,
  ext: string
): SignatureCheckResult {
  return inspectMediaSignature(new Uint8Array(header.buffer, header.byteOffset, header.byteLength), expectedCategory, ext);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function generateShareToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export interface SignedMediaPayload {
  fileId: string;
  storageKey: string;
  mimeType: string;
  downloadName: string;
  allowDownload: boolean;
  protectedView?: boolean;
  uaHash?: string;
  dl: boolean;
  exp: number;
}

export function hashUserAgent(userAgent: string | undefined): string {
  return crypto
    .createHash('sha256')
    .update((userAgent || 'unknown').slice(0, 256))
    .digest('hex')
    .slice(0, 20);
}

export function createSignedMediaToken(
  payload: SignedMediaPayload,
  secret: string
): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySignedMediaToken(
  token: string,
  secret: string
): SignedMediaPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return null;
    if (typeof parsed.storageKey !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(parsed.storageKey)) {
      return null;
    }
    return parsed as SignedMediaPayload;
  } catch {
    return null;
  }
}

export function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();

  // Periodic cleanup
  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (now > entry.resetAt) hits.delete(key);
    }
  }, Math.max(windowMs, 60_000)).unref();

  return {
    check(key: string): { allowed: boolean; remaining: number; resetAt: number } {
      const now = Date.now();
      const existing = hits.get(key);
      if (!existing || now > existing.resetAt) {
        const entry = { count: 1, resetAt: now + windowMs };
        hits.set(key, entry);
        return { allowed: true, remaining: maxRequests - 1, resetAt: entry.resetAt };
      }
      if (existing.count >= maxRequests) {
        return { allowed: false, remaining: 0, resetAt: existing.resetAt };
      }
      existing.count += 1;
      return { allowed: true, remaining: maxRequests - existing.count, resetAt: existing.resetAt };
    },
  };
}
