import crypto from 'node:crypto';
import type { MediaCategory } from '../src/shared/mediaConfig.ts';

const EICAR_TEST_SIGNATURE = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

export interface SignatureCheckResult {
  valid: boolean;
  quarantined: boolean;
  detectedCategory?: MediaCategory;
  reason?: string;
}

function asciiAt(buf: Buffer, start: number, end: number): string {
  if (buf.length < end) return '';
  return buf.subarray(start, end).toString('ascii');
}

export function inspectFileSignature(
  header: Buffer,
  expectedCategory: MediaCategory,
  ext: string
): SignatureCheckResult {
  if (header.length === 0) {
    return { valid: false, quarantined: false, reason: 'Empty file uploaded.' };
  }

  // Malware / suspicious executable header screening
  const headText = header.subarray(0, Math.min(header.length, 4096)).toString('utf8');
  if (headText.includes(EICAR_TEST_SIGNATURE)) {
    return {
      valid: false,
      quarantined: true,
      reason: 'File quarantined: malware test signature detected.',
    };
  }
  // Windows PE executable (MZ) or Linux ELF binary or shell script
  if (
    (header.length >= 2 && header[0] === 0x4d && header[1] === 0x5a) ||
    (header.length >= 4 && header[0] === 0x7f && header[1] === 0x45 && header[2] === 0x4c && header[3] === 0x46) ||
    asciiAt(header, 0, 2) === '#!'
  ) {
    return {
      valid: false,
      quarantined: true,
      reason: 'File quarantined: executable binary signature is not permitted.',
    };
  }

  // Block HTML/SVG active script payloads masquerading as images/documents
  const loweredHead = headText.trimStart().toLowerCase();
  if (
    loweredHead.startsWith('<!doctype html') ||
    loweredHead.startsWith('<html') ||
    loweredHead.startsWith('<script') ||
    (expectedCategory === 'image' && loweredHead.includes('<svg'))
  ) {
    return {
      valid: false,
      quarantined: true,
      reason: 'File quarantined: active markup/script payload detected.',
    };
  }

  const lowerExt = ext.toLowerCase();

  // Images
  if (lowerExt === '.jpg' || lowerExt === '.jpeg') {
    const ok = header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
    return ok
      ? { valid: true, quarantined: false, detectedCategory: 'image' }
      : { valid: false, quarantined: false, reason: 'File contents do not match JPEG signature.' };
  }
  if (lowerExt === '.png') {
    const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ok = header.length >= 8 && header.subarray(0, 8).equals(sig);
    return ok
      ? { valid: true, quarantined: false, detectedCategory: 'image' }
      : { valid: false, quarantined: false, reason: 'File contents do not match PNG signature.' };
  }
  if (lowerExt === '.gif') {
    const ok = asciiAt(header, 0, 4) === 'GIF8';
    return ok
      ? { valid: true, quarantined: false, detectedCategory: 'image' }
      : { valid: false, quarantined: false, reason: 'File contents do not match GIF signature.' };
  }
  if (lowerExt === '.webp') {
    const ok = asciiAt(header, 0, 4) === 'RIFF' && asciiAt(header, 8, 12) === 'WEBP';
    return ok
      ? { valid: true, quarantined: false, detectedCategory: 'image' }
      : { valid: false, quarantined: false, reason: 'File contents do not match WEBP signature.' };
  }

  // PDF
  if (lowerExt === '.pdf') {
    const ok = asciiAt(header, 0, 5) === '%PDF-';
    return ok
      ? { valid: true, quarantined: false, detectedCategory: 'pdf' }
      : { valid: false, quarantined: false, reason: 'File contents do not match PDF signature.' };
  }

  // Video
  if (lowerExt === '.mp4' || lowerExt === '.mov') {
    const ok = asciiAt(header, 4, 8) === 'ftyp';
    return ok
      ? { valid: true, quarantined: false, detectedCategory: 'video' }
      : { valid: false, quarantined: false, reason: `File contents do not match ${lowerExt.toUpperCase()} container signature.` };
  }
  if (lowerExt === '.webm') {
    const ok =
      header.length >= 4 &&
      header[0] === 0x1a &&
      header[1] === 0x45 &&
      header[2] === 0xdf &&
      header[3] === 0xa3;
    return ok
      ? { valid: true, quarantined: false, detectedCategory: 'video' }
      : { valid: false, quarantined: false, reason: 'File contents do not match WEBM container signature.' };
  }

  // Audio
  if (lowerExt === '.mp3') {
    const hasId3 = asciiAt(header, 0, 3) === 'ID3';
    const hasSync = header.length >= 2 && header[0] === 0xff && (header[1] & 0xe0) === 0xe0;
    return hasId3 || hasSync
      ? { valid: true, quarantined: false, detectedCategory: 'audio' }
      : { valid: false, quarantined: false, reason: 'File contents do not match MP3 signature.' };
  }
  if (lowerExt === '.wav') {
    const ok = asciiAt(header, 0, 4) === 'RIFF' && asciiAt(header, 8, 12) === 'WAVE';
    return ok
      ? { valid: true, quarantined: false, detectedCategory: 'audio' }
      : { valid: false, quarantined: false, reason: 'File contents do not match WAV signature.' };
  }
  if (lowerExt === '.aac') {
    const hasAdts = header.length >= 2 && header[0] === 0xff && (header[1] & 0xf0) === 0xf0;
    const hasFtyp = asciiAt(header, 4, 8) === 'ftyp';
    return hasAdts || hasFtyp
      ? { valid: true, quarantined: false, detectedCategory: 'audio' }
      : { valid: false, quarantined: false, reason: 'File contents do not match AAC signature.' };
  }
  if (lowerExt === '.ogg') {
    const ok = asciiAt(header, 0, 4) === 'OggS';
    return ok
      ? { valid: true, quarantined: false, detectedCategory: 'audio' }
      : { valid: false, quarantined: false, reason: 'File contents do not match OGG signature.' };
  }

  return { valid: false, quarantined: false, reason: 'Unsupported file format.' };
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
