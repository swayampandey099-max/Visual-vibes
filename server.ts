import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import helmet from 'helmet';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import {
  DEFAULT_MAX_FILE_SIZE_BYTES,
  UPLOAD_CHUNK_SIZE_BYTES,
  formatBytes,
  getFormatByExtension,
  getMaxFileSizeBytes,
  isMimeCompatibleWithCategory,
  sanitizeDisplayFileName,
  type MediaCategory,
} from './src/shared/mediaConfig.ts';
import { createObjectStorageKey, createStableId } from './src/shared/ids.ts';
import { redisCache } from './server/adapters/redisCache.ts';
import { compressionMiddleware } from './server/adapters/compression.ts';
import { getLoadBalancerStatus, loadBalancerMiddleware } from './server/adapters/loadBalancer.ts';
import { inspectSupabaseStorageConfiguration } from './server/adapters/supabaseStorage.ts';
import {
  registerMarketplaceAndServiceRoutes,
  warmPublicCatalogCaches,
} from './server/marketplaceRoutes.ts';
import {
  createRateLimiter,
  createSignedMediaToken,
  generateShareToken,
  hashPassword,
  hashUserAgent,
  inspectFileSignature,
  verifyPassword,
  verifySignedMediaToken,
} from './server/mediaSecurity.ts';
import {
  STORAGE_ROOT,
  ensureStorageDirs,
  loadMetaState,
  recordSecurityEvent,
  saveMetaState,
} from './server/storageStore.ts';
import {
  requireAdmin,
  requireAuth,
  type AuthedRequest,
} from './server/authMiddleware.ts';
import {
  canAccessMediaObject,
  canMutateFeedPost,
  canMutateMediaObject,
  isShareLinkActive,
} from './server/filePermissions.ts';
import { objectStorage } from './server/objectStorage.ts';
import {
  buildMigrationStorageExport,
  createMetadataSnapshot,
  listMetadataSnapshots,
  startAutomatedBackupSchedule,
} from './server/backupService.ts';

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const PORT = Number(process.env.PORT || 3000);
function resolveSigningSecret(): string {
  if (process.env.MEDIA_SIGNING_SECRET) {
    return process.env.MEDIA_SIGNING_SECRET;
  }
  ensureStorageDirs();
  const secretPath = path.resolve(STORAGE_ROOT, '.signing-secret');
  try {
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const created = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretPath, created, { mode: 0o600 });
    return created;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const MEDIA_SIGNING_SECRET = resolveSigningSecret();

ensureStorageDirs();
startAutomatedBackupSchedule();

function resolveConfiguredMaxBytes(category: MediaCategory): number {
  const envMb =
    category === 'image'
      ? Number(process.env.MAX_IMAGE_UPLOAD_SIZE_MB)
      : category === 'video'
      ? Number(process.env.MAX_VIDEO_UPLOAD_SIZE_MB)
      : Number(process.env.MAX_OTHER_UPLOAD_SIZE_MB);
  if (Number.isFinite(envMb) && envMb > 0) {
    return Math.min(Math.round(envMb * 1024 * 1024), 50 * 1024 ** 3);
  }
  return getMaxFileSizeBytes(category);
}

const MAX_UPLOAD_CEILING_BYTES = Math.max(
  DEFAULT_MAX_FILE_SIZE_BYTES,
  resolveConfiguredMaxBytes('image'),
  resolveConfiguredMaxBytes('video'),
  resolveConfiguredMaxBytes('audio')
);

const ALLOWED_APP_HOSTS = new Set<string>();
if (process.env.APP_URL) {
  try {
    ALLOWED_APP_HOSTS.add(new URL(process.env.APP_URL).host.toLowerCase());
  } catch {
    // ignore invalid APP_URL at boot
  }
}

function isAllowedOriginHost(candidateHost: string, requestHost: string): boolean {
  const normCandidate = candidateHost.toLowerCase().trim();
  const normRequest = requestHost.toLowerCase().trim();
  if (!normCandidate) return false;
  if (normRequest && normCandidate === normRequest) return true;
  return ALLOWED_APP_HOSTS.has(normCandidate);
}

function logEvent(level: 'info' | 'warn' | 'error', event: string, meta?: Record<string, unknown>) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(meta || {}),
  };
  if (level === 'error') {
    console.error(JSON.stringify(entry));
  } else {
    console.log(JSON.stringify(entry));
  }
}

// ---------------------------------------------------------------------------
// Rate limiters (Upstash Redis distributed when configured, memory fallback)
// ---------------------------------------------------------------------------
const generalLimiter = { max: 600, windowSec: 60, fallback: createRateLimiter(600, 60_000) };
const streamLimiter = { max: 3000, windowSec: 60, fallback: createRateLimiter(3000, 60_000) };
const uploadLimiter = { max: 1500, windowSec: 60, fallback: createRateLimiter(1500, 60_000) };
const shareVerifyLimiter = { max: 25, windowSec: 60, fallback: createRateLimiter(25, 60_000) };

function applyRateLimit(
  limiter: { max: number; windowSec: number; fallback: ReturnType<typeof createRateLimiter> },
  label: string
) {
  return async (req: AuthedRequest, res: Response, next: NextFunction): Promise<void> => {
    const key = `${label}:${req.user?.uid || req.ip || 'unknown'}`;
    let allowed = true;
    try {
      const result = await redisCache.checkRateLimit(key, limiter.max, limiter.windowSec);
      allowed = result.allowed;
    } catch {
      allowed = limiter.fallback.check(key).allowed;
    }
    if (!allowed) {
      const state = loadMetaState();
      state.stats.rateLimitHits += 1;
      recordSecurityEvent(state, {
        type: 'rate_limited',
        summary: `Rate limit triggered on ${label}`,
        actor: req.user?.email || req.ip,
      });
      saveMetaState(state);
      res.status(429).json({ error: 'Too many requests. Please slow down and try again.' });
      return;
    }
    next();
  };
}

// ---------------------------------------------------------------------------
// In-memory active chunk upload sessions
// ---------------------------------------------------------------------------
interface UploadSession {
  uploadId: string;
  fileId: string;
  ownerUid: string;
  ownerEmail: string;
  originalName: string;
  sanitizedName: string;
  mimeType: string;
  extension: string;
  mediaType: 'image' | 'video' | 'audio' | 'pdf';
  sizeBytes: number;
  chunkSizeBytes: number;
  totalChunks: number;
  receivedChunks: Set<number>;
  createdAt: number;
}

const activeUploads = new Map<string, UploadSession>();

// Periodically expire abandoned upload sessions (older than 2 hours)
setInterval(() => {
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  for (const [id, session] of activeUploads.entries()) {
    if (session.createdAt < cutoff) {
      activeUploads.delete(id);
      objectStorage.cleanupChunks(id);
    }
  }
}, 10 * 60_000).unref();

// ---------------------------------------------------------------------------
// Express App Setup
// ---------------------------------------------------------------------------
const app = express();
app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    crossOriginResourcePolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'no-referrer' },
  })
);
app.use(compressionMiddleware);
app.use(loadBalancerMiddleware);

// Same-origin / explicit host CORS check on API routes (no wildcard on authed endpoints)
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  const rawHost = req.headers['x-forwarded-host'] || req.headers.host || '';
  const host = String(rawHost).split(',')[0].trim();
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (isAllowedOriginHost(originHost, host)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type');
      }
    } catch {
      // malformed origin ignored
    }
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

const generalApiLimiterMiddleware = applyRateLimit(generalLimiter, 'api');
app.use('/api', (req: AuthedRequest, res: Response, next: NextFunction) => {
  if (req.path.startsWith('/media/stream') || req.path.startsWith('/media/upload/chunk')) {
    next();
    return;
  }
  generalApiLimiterMiddleware(req, res, next);
});

// Raw binary chunk handler BEFORE express.json()
app.put(
  '/api/media/upload/chunk/:uploadId/:index',
  requireAuth,
  requireAdmin,
  applyRateLimit(uploadLimiter, 'upload_chunk'),
  express.raw({ type: () => true, limit: '6mb' }),
  (req: AuthedRequest, res: Response) => {
    const { uploadId, index } = req.params;
    const chunkIndex = Number(index);
    if (!Number.isInteger(chunkIndex) || chunkIndex < 0) {
      res.status(400).json({ error: 'Invalid chunk index.' });
      return;
    }
    const session = activeUploads.get(uploadId);
    if (!session) {
      res.status(404).json({ error: 'Upload session not found or expired.' });
      return;
    }
    if (session.ownerUid !== req.user?.uid) {
      res.status(403).json({ error: 'Not authorized for this upload session.' });
      return;
    }
    if (chunkIndex >= session.totalChunks) {
      res.status(400).json({ error: 'Chunk index exceeds declared total.' });
      return;
    }
    const body = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0) {
      res.status(400).json({ error: 'Chunk payload must be non-empty binary data.' });
      return;
    }
    if (body.length > session.chunkSizeBytes) {
      res.status(413).json({ error: 'Chunk payload exceeds expected chunk size.' });
      return;
    }
    try {
      objectStorage.putChunk(uploadId, chunkIndex, body);
      session.receivedChunks.add(chunkIndex);
      res.json({
        uploadId,
        chunkIndex,
        receivedCount: session.receivedChunks.size,
        totalChunks: session.totalChunks,
      });
    } catch {
      res.status(500).json({ error: 'Failed to store uploaded chunk.' });
    }
  }
);

app.use('/api', express.json({ limit: '1mb' }));

// Health endpoint (minimal, non-sensitive)
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Upload Pipeline Endpoints
// ---------------------------------------------------------------------------
const initUploadSchema = z.object({
  fileName: z.string().min(1).max(200),
  mimeType: z.string().min(1).max(120),
  sizeBytes: z.number().int().positive().max(MAX_UPLOAD_CEILING_BYTES),
});

app.post(
  '/api/media/upload/init',
  requireAuth,
  requireAdmin,
  applyRateLimit(uploadLimiter, 'upload_init'),
  (req: AuthedRequest, res: Response) => {
    const parsed = initUploadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid upload request metadata.' });
      return;
    }
    const { fileName, mimeType, sizeBytes } = parsed.data;
    const format = getFormatByExtension(fileName, mimeType);
    if (!format) {
      const state = loadMetaState();
      state.stats.uploadsRejected += 1;
      recordSecurityEvent(state, {
        type: 'upload_rejected',
        summary: `Disallowed file extension rejected: ${sanitizeDisplayFileName(fileName)}`,
        actor: req.user?.email,
      });
      saveMetaState(state);
      res.status(400).json({
        error: 'Unsupported file format. Allowed: JPG, JPEG, PNG, WEBP, GIF, AVIF, BMP, MP4, WEBM, MOV, M4V, MKV, MP3, WAV, AAC, M4A, OGG, FLAC, PDF, TXT.',
      });
      return;
    }
    const normalizedMime = mimeType.toLowerCase().trim();
    if (!isMimeCompatibleWithCategory(normalizedMime, format.category)) {
      const state = loadMetaState();
      state.stats.uploadsRejected += 1;
      saveMetaState(state);
      res.status(400).json({
        error: `MIME type "${normalizedMime}" is not compatible with ${format.label} media.`,
      });
      return;
    }
    const categoryCap = resolveConfiguredMaxBytes(format.category);
    if (sizeBytes > categoryCap) {
      const state = loadMetaState();
      state.stats.uploadsRejected += 1;
      recordSecurityEvent(state, {
        type: 'upload_rejected',
        summary: `Rejected oversized ${format.category} upload (${formatBytes(sizeBytes)} > ${formatBytes(categoryCap)})`,
        actor: req.user?.email,
      });
      saveMetaState(state);
      res.status(413).json({
        error: `File exceeds the configured ${format.category} limit of ${formatBytes(categoryCap)}.`,
      });
      return;
    }

    const uploadId = createStableId('upl');
    const fileId = createStableId('fil');
    const chunkSizeBytes = UPLOAD_CHUNK_SIZE_BYTES;
    const totalChunks = Math.max(1, Math.ceil(sizeBytes / chunkSizeBytes));

    const session: UploadSession = {
      uploadId,
      fileId,
      ownerUid: req.user!.uid,
      ownerEmail: req.user!.email,
      originalName: sanitizeDisplayFileName(fileName),
      sanitizedName: sanitizeDisplayFileName(fileName),
      mimeType: format.mimeTypes[0],
      extension: format.ext,
      mediaType: format.category,
      sizeBytes,
      chunkSizeBytes,
      totalChunks,
      receivedChunks: new Set<number>(),
      createdAt: Date.now(),
    };
    activeUploads.set(uploadId, session);
    res.status(201).json({
      uploadId,
      fileId,
      chunkSizeBytes: UPLOAD_CHUNK_SIZE_BYTES,
      totalChunks,
      mediaType: format.category,
      mimeType: format.mimeTypes[0],
      extension: format.ext,
    });
  }
);

app.post(
  '/api/media/upload/complete/:uploadId',
  requireAuth,
  requireAdmin,
  applyRateLimit(uploadLimiter, 'upload_complete'),
  async (req: AuthedRequest, res: Response) => {
    const { uploadId } = req.params;
    const session = activeUploads.get(uploadId);
    if (!session) {
      res.status(404).json({ error: 'Upload session not found.' });
      return;
    }
    if (session.ownerUid !== req.user?.uid) {
      res.status(403).json({ error: 'Not authorized for this upload session.' });
      return;
    }
    if (session.receivedChunks.size !== session.totalChunks) {
      res.status(400).json({
        error: `Upload incomplete (${session.receivedChunks.size}/${session.totalChunks} chunks received).`,
      });
      return;
    }

    const storageKey = createObjectStorageKey();

    try {
      const { sizeBytes: totalWritten, sha256, header: headerBuf } =
        await objectStorage.assembleFromChunks(uploadId, session.totalChunks, storageKey);

      if (totalWritten !== session.sizeBytes) {
        objectStorage.remove(storageKey);
        activeUploads.delete(uploadId);
        objectStorage.cleanupChunks(uploadId);
        const state = loadMetaState();
        state.stats.uploadsRejected += 1;
        recordSecurityEvent(state, {
          type: 'upload_rejected',
          summary: `Integrity mismatch on "${session.originalName}" (expected ${session.sizeBytes} bytes, received ${totalWritten})`,
          actor: session.ownerEmail,
        });
        saveMetaState(state);
        res.status(400).json({ error: 'Uploaded file size did not match declared metadata.' });
        return;
      }

      // Verify actual magic-byte file signature + malware scan
      const sigResult = inspectFileSignature(headerBuf, session.mediaType, session.extension);
      const state = loadMetaState();

      if (!sigResult.valid) {
        objectStorage.remove(storageKey);
        if (sigResult.quarantined) {
          state.stats.quarantinedCount += 1;
          recordSecurityEvent(state, {
            type: 'quarantine',
            summary: `Quarantined "${session.originalName}": ${sigResult.reason}`,
            actor: session.ownerEmail,
          });
        } else {
          state.stats.uploadsRejected += 1;
          recordSecurityEvent(state, {
            type: 'upload_rejected',
            summary: `Rejected "${session.originalName}": ${sigResult.reason}`,
            actor: session.ownerEmail,
          });
        }
        saveMetaState(state);
        activeUploads.delete(uploadId);
        objectStorage.cleanupChunks(uploadId);
        res.status(400).json({
          error: sigResult.reason || 'File failed security validation.',
          quarantined: sigResult.quarantined,
        });
        return;
      }

      // Duplicate detection scoped to same owner
      const existingDup = Object.values(state.objects).find(
        (obj) => obj.ownerUid === session.ownerUid && obj.sha256 === sha256
      );

      const resolvedMime = sigResult.detectedMime || session.mimeType;

      state.objects[session.fileId] = {
        fileId: session.fileId,
        storageKey,
        ownerUid: session.ownerUid,
        ownerEmail: session.ownerEmail,
        fileName: session.sanitizedName,
        originalName: session.originalName,
        mimeType: resolvedMime,
        extension: session.extension,
        mediaType: session.mediaType,
        sizeBytes: totalWritten,
        sha256,
        scanStatus: 'clean',
        createdAt: new Date().toISOString(),
      };
      saveMetaState(state);

      activeUploads.delete(uploadId);
      objectStorage.cleanupChunks(uploadId);

      res.status(201).json({
        fileId: session.fileId,
        storageKey,
        fileName: session.sanitizedName,
        originalName: session.originalName,
        mimeType: resolvedMime,
        extension: session.extension,
        mediaType: session.mediaType,
        sizeBytes: totalWritten,
        sha256,
        scanStatus: 'clean',
        status: 'ready',
        isDuplicate: Boolean(existingDup),
        duplicateFileName: existingDup?.fileName || null,
      });
    } catch {
      objectStorage.remove(storageKey);
      objectStorage.cleanupChunks(uploadId);
      activeUploads.delete(uploadId);
      res.status(500).json({ error: 'Server failed while finalizing the upload.' });
    }
  }
);

app.delete('/api/media/upload/:uploadId', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
  const { uploadId } = req.params;
  const session = activeUploads.get(uploadId);
  if (session && session.ownerUid !== req.user?.uid) {
    res.status(403).json({ error: 'Not authorized to cancel this upload.' });
    return;
  }
  activeUploads.delete(uploadId);
  objectStorage.cleanupChunks(uploadId);
  res.json({ cancelled: true });
});

// ---------------------------------------------------------------------------
// Authenticated Signed URL Issuance & Deletion
// ---------------------------------------------------------------------------
app.post('/api/media/:fileId/signed-url', requireAuth, (req: AuthedRequest, res: Response) => {
  const { fileId } = req.params;
  const dl = Boolean(req.body?.download);
  const state = loadMetaState();
  const record = state.objects[fileId];
  if (!record) {
    res.status(404).json({ error: 'Media object not found on storage server.' });
    return;
  }
  const user = req.user!;
  const decision = canAccessMediaObject(state, record, user, dl);
  if (!decision.allowed) {
    recordSecurityEvent(state, {
      type: 'share_denied',
      summary: `Unauthorized access attempt on "${record.fileName}"`,
      actor: user.email,
    });
    saveMetaState(state);
    res.status(403).json({ error: decision.reason || 'Access denied.' });
    return;
  }

  const allowDownload = decision.allowDownload;
  const protectedView = !dl && (!allowDownload || Boolean(req.body?.protectedView));
  const exp = Date.now() + 60 * 60 * 1000;
  const uaHash = hashUserAgent(req.headers['user-agent']);
  const token = createSignedMediaToken(
    {
      fileId: record.fileId,
      storageKey: record.storageKey,
      mimeType: record.mimeType,
      downloadName: record.originalName,
      allowDownload,
      protectedView,
      uaHash,
      dl,
      exp,
    },
    MEDIA_SIGNING_SECRET
  );

  res.json({
    url: `/api/media/stream?token=${encodeURIComponent(token)}`,
    expiresAt: new Date(exp).toISOString(),
    allowDownload,
    protectedView,
    mimeType: record.mimeType,
    sizeBytes: record.sizeBytes,
  });
});

app.delete('/api/media/:fileId', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
  const { fileId } = req.params;
  const state = loadMetaState();
  const record = state.objects[fileId];
  if (!record) {
    res.status(200).json({ deleted: true, alreadyGone: true });
    return;
  }
  if (!canMutateMediaObject(record, req.user!)) {
    res.status(403).json({ error: 'Not authorized to delete this file.' });
    return;
  }
  objectStorage.remove(record.storageKey);
  delete state.objects[fileId];
  // Revoke any linked shares
  for (const link of Object.values(state.shareLinks)) {
    if (link.fileId === fileId) link.isRevoked = true;
  }
  for (const perm of Object.values(state.privateShares)) {
    if (perm.fileId === fileId) perm.isRevoked = true;
  }
  saveMetaState(state);
  res.json({ deleted: true });
});

// ---------------------------------------------------------------------------
// Signed Streaming Endpoint with HTTP Range Requests (Video/Audio seek)
// ---------------------------------------------------------------------------
const PROTECTED_CHUNK_MAX_BYTES = 8 * 1024 * 1024; // 8 MB smooth segment cap for low-latency HD/4K playback

app.get('/api/media/stream', applyRateLimit(streamLimiter, 'media_stream'), (req: Request, res: Response) => {
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  const payload = verifySignedMediaToken(token, MEDIA_SIGNING_SECRET);
  if (!payload) {
    res.status(403).json({ error: 'Signed media link is invalid or expired.' });
    return;
  }
  if (payload.dl && !payload.allowDownload) {
    res.status(403).json({ error: 'Download not permitted.' });
    return;
  }

  // Bind signed URL to originating client User-Agent to deter link scraping/transfer
  if (payload.uaHash && hashUserAgent(req.headers['user-agent']) !== payload.uaHash) {
    const state = loadMetaState();
    recordSecurityEvent(state, {
      type: 'share_denied',
      summary: 'Blocked media stream with mismatched client fingerprint',
    });
    saveMetaState(state);
    res.status(403).json({ error: 'Stream token is bound to another viewing session.' });
    return;
  }

  // Anti-download & anti-hotlink guards for protected view-only streams
  if (payload.protectedView && !payload.dl) {
    const fetchDest = String(req.headers['sec-fetch-dest'] || '').toLowerCase();
    const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
    if (fetchDest === 'document' || fetchSite === 'cross-site') {
      const state = loadMetaState();
      recordSecurityEvent(state, {
        type: 'share_denied',
        summary: `Blocked direct/cross-site media access attempt (${fetchDest || fetchSite})`,
      });
      saveMetaState(state);
      res.status(403).json({ error: 'Direct navigation or cross-site embedding is blocked for protected media.' });
      return;
    }
    const referer = String(req.headers.referer || '');
    const rawHost = req.headers['x-forwarded-host'] || req.headers.host || '';
    const host = String(rawHost).split(',')[0].trim();
    if (referer && host) {
      try {
        const refHost = new URL(referer).host;
        if (!isAllowedOriginHost(refHost, host)) {
          res.status(403).json({ error: 'Hotlinking protected media is not permitted.' });
          return;
        }
      } catch {
        res.status(403).json({ error: 'Invalid request origin.' });
        return;
      }
    }
  }

  if (!objectStorage.exists(payload.storageKey)) {
    res.status(404).json({ error: 'Media binary not found.' });
    return;
  }

  let stat;
  try {
    stat = objectStorage.stat(payload.storageKey);
  } catch {
    res.status(400).json({ error: 'Invalid media reference.' });
    return;
  }
  const totalSize = stat.size;
  const safeName = sanitizeDisplayFileName(payload.downloadName).replace(/"/g, '');
  const isStreamableAv = /^(video|audio)\//i.test(payload.mimeType);
  const weakEtag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;

  res.setHeader('Content-Type', payload.mimeType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('ETag', weakEtag);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet');
  res.setHeader('Connection', 'keep-alive');

  if (payload.protectedView && !payload.dl) {
    // Allow browser-local private caching of video/audio segments so seeking/scrubbing is instant
    res.setHeader(
      'Cache-Control',
      isStreamableAv ? 'private, max-age=300, immutable' : 'private, max-age=120'
    );
    res.setHeader('Content-Disposition', 'inline');
  } else {
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader(
      'Content-Disposition',
      `${payload.dl ? 'attachment' : 'inline'}; filename="${safeName}"`
    );
  }

  if (req.headers['if-none-match'] === weakEtag && !req.headers.range && !payload.dl) {
    res.status(304).end();
    return;
  }

  const pipeSafely = (stream: ReturnType<typeof objectStorage.createReadStream>) => {
    const cleanup = () => {
      if (!stream.destroyed) stream.destroy();
    };
    res.on('close', cleanup);
    res.on('error', cleanup);
    stream.on('error', () => {
      cleanup();
      if (!res.headersSent) {
        res.status(500).end();
      } else {
        res.end();
      }
    });
    stream.pipe(res);
  };

  const range = req.headers.range;
  if (range && !payload.dl) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match) {
      res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
      return;
    }
    const start = match[1] ? Number(match[1]) : 0;
    const requestedEnd = match[2] ? Math.min(Number(match[2]), totalSize - 1) : totalSize - 1;
    // Allow larger smooth 8 MB segments for video/audio so HD/4K streams never stutter
    const end = payload.protectedView
      ? Math.min(requestedEnd, start + PROTECTED_CHUNK_MAX_BYTES - 1, totalSize - 1)
      : requestedEnd;
    if (start >= totalSize || start > end) {
      res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
      return;
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
    res.setHeader('Content-Length', String(end - start + 1));
    pipeSafely(objectStorage.createReadStream(payload.storageKey, { start, end }));
    return;
  }

  res.setHeader('Content-Length', String(totalSize));
  pipeSafely(objectStorage.createReadStream(payload.storageKey));
});

// ---------------------------------------------------------------------------
// Public & Private Sharing Endpoints (Server-Side Enforced)
// ---------------------------------------------------------------------------
const createShareSchema = z.object({
  linkId: z.string().min(4).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  fileId: z.string().min(4).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  allowDownload: z.boolean(),
  password: z.string().max(128).optional(),
  expiresAt: z.string().max(64).optional(),
});

app.post('/api/shares/links', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
  const parsed = createShareSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid share link parameters.' });
    return;
  }
  const { linkId, fileId, allowDownload, password, expiresAt } = parsed.data;
  const state = loadMetaState();
  const obj = state.objects[fileId];
  if (!obj) {
    res.status(404).json({ error: 'File not found on storage server.' });
    return;
  }
  if (!canMutateMediaObject(obj, req.user!)) {
    res.status(403).json({ error: 'Only the file owner can create share links.' });
    return;
  }

  const token = generateShareToken();
  const passwordHash = password && password.trim().length > 0 ? hashPassword(password.trim()) : undefined;

  state.shareLinks[token] = {
    linkId,
    token,
    fileId,
    ownerUid: obj.ownerUid,
    passwordHash,
    allowDownload,
    expiresAt: expiresAt || undefined,
    isRevoked: false,
    accessCount: 0,
    createdAt: new Date().toISOString(),
  };
  saveMetaState(state);

  res.status(201).json({
    linkId,
    token,
    isPasswordProtected: Boolean(passwordHash),
    allowDownload,
    expiresAt: expiresAt || null,
  });
});

app.post('/api/shares/links/:token/revoke', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
  const { token } = req.params;
  const state = loadMetaState();
  const link = state.shareLinks[token];
  if (!link) {
    res.status(404).json({ error: 'Share link not found.' });
    return;
  }
  if (link.ownerUid !== req.user?.uid && !req.user?.isAdmin) {
    res.status(403).json({ error: 'Not authorized to revoke this link.' });
    return;
  }
  link.isRevoked = true;
  saveMetaState(state);
  res.json({ revoked: true });
});

const updateShareSchema = z.object({
  allowDownload: z.boolean().optional(),
  isRevoked: z.boolean().optional(),
  expiresAt: z.string().max(64).optional(),
  password: z.string().max(128).optional(),
});

app.post('/api/shares/links/:token/update', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
  const { token } = req.params;
  const parsed = updateShareSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid share update parameters.' });
    return;
  }
  const state = loadMetaState();
  const link = state.shareLinks[token];
  if (!link) {
    res.status(404).json({ error: 'Share link not found.' });
    return;
  }
  if (link.ownerUid !== req.user?.uid && !req.user?.isAdmin) {
    res.status(403).json({ error: 'Not authorized to modify this link.' });
    return;
  }
  if (typeof parsed.data.allowDownload === 'boolean') link.allowDownload = parsed.data.allowDownload;
  if (typeof parsed.data.isRevoked === 'boolean') link.isRevoked = parsed.data.isRevoked;
  if (typeof parsed.data.expiresAt === 'string') link.expiresAt = parsed.data.expiresAt || undefined;
  if (typeof parsed.data.password === 'string') {
    link.passwordHash = parsed.data.password.trim() ? hashPassword(parsed.data.password.trim()) : undefined;
  }
  saveMetaState(state);
  res.json({ updated: true, isPasswordProtected: Boolean(link.passwordHash) });
});

const privateShareSchema = z.object({
  permId: z.string().min(4).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  fileId: z.string().min(4).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  recipientEmail: z.string().email().max(254),
  permission: z.enum(['view', 'download']),
});

app.post('/api/shares/private', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
  const parsed = privateShareSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid recipient email or permission.' });
    return;
  }
  const { permId, fileId, recipientEmail, permission } = parsed.data;
  const state = loadMetaState();
  const obj = state.objects[fileId];
  if (!obj) {
    res.status(404).json({ error: 'File not found on storage server.' });
    return;
  }
  if (obj.ownerUid !== req.user?.uid && !req.user?.isAdmin) {
    res.status(403).json({ error: 'Only the file owner can share privately.' });
    return;
  }

  state.privateShares[permId] = {
    permId,
    fileId,
    ownerUid: obj.ownerUid,
    recipientEmail: recipientEmail.toLowerCase().trim(),
    permission,
    isRevoked: false,
    createdAt: new Date().toISOString(),
  };
  saveMetaState(state);
  res.status(201).json({ ok: true, permId });
});

app.post('/api/shares/private/:permId/revoke', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
  const { permId } = req.params;
  const state = loadMetaState();
  const perm = state.privateShares[permId];
  if (!perm) {
    res.json({ revoked: true });
    return;
  }
  if (perm.ownerUid !== req.user?.uid && !req.user?.isAdmin) {
    res.status(403).json({ error: 'Not authorized to revoke this permission.' });
    return;
  }
  perm.isRevoked = true;
  saveMetaState(state);
  res.json({ revoked: true });
});

// Public metadata lookup for /share/:token
app.get(
  '/api/share/:token',
  applyRateLimit(shareVerifyLimiter, 'share_meta'),
  (req: Request, res: Response) => {
    const { token } = req.params;
    const state = loadMetaState();
    const link = state.shareLinks[token];
    const check = isShareLinkActive(link);
    if (!check.active || !link) {
      res.status(check.status).json({ error: check.error || 'This shared link is unavailable.' });
      return;
    }
    const obj = state.objects[link.fileId];
    if (!obj) {
      res.status(404).json({ error: 'The shared file is no longer available.' });
      return;
    }

    if (link.passwordHash) {
      res.json({
        requiresPassword: true,
        fileName: obj.fileName,
        mediaType: obj.mediaType,
        sizeBytes: obj.sizeBytes,
        allowDownload: link.allowDownload,
        protectedView: !link.allowDownload,
        expiresAt: link.expiresAt || null,
      });
      return;
    }

    link.accessCount += 1;
    recordSecurityEvent(state, {
      type: 'share_accessed',
      summary: `Public share opened: "${obj.fileName}"`,
    });
    saveMetaState(state);

    const uaHash = hashUserAgent(req.headers['user-agent']);
    const exp = Date.now() + 30 * 60 * 1000;
    const viewToken = createSignedMediaToken(
      {
        fileId: obj.fileId,
        storageKey: obj.storageKey,
        mimeType: obj.mimeType,
        downloadName: obj.originalName,
        allowDownload: link.allowDownload,
        protectedView: !link.allowDownload,
        uaHash,
        dl: false,
        exp,
      },
      MEDIA_SIGNING_SECRET
    );
    const downloadUrl = link.allowDownload
      ? `/api/media/stream?token=${encodeURIComponent(
          createSignedMediaToken(
            {
              fileId: obj.fileId,
              storageKey: obj.storageKey,
              mimeType: obj.mimeType,
              downloadName: obj.originalName,
              allowDownload: true,
              uaHash,
              dl: true,
              exp,
            },
            MEDIA_SIGNING_SECRET
          )
        )}`
      : null;

    res.json({
      requiresPassword: false,
      fileName: obj.fileName,
      mimeType: obj.mimeType,
      mediaType: obj.mediaType,
      sizeBytes: obj.sizeBytes,
      allowDownload: link.allowDownload,
      protectedView: !link.allowDownload,
      expiresAt: link.expiresAt || null,
      streamUrl: `/api/media/stream?token=${encodeURIComponent(viewToken)}`,
      downloadUrl,
    });
  }
);

const verifySharePasswordSchema = z.object({
  password: z.string().min(1).max(128),
});

// Verify password on protected public link
app.post(
  '/api/share/:token/verify',
  applyRateLimit(shareVerifyLimiter, 'share_verify'),
  (req: Request, res: Response) => {
    const { token } = req.params;
    const parsed = verifySharePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid password.' });
      return;
    }
    const password = parsed.data.password;
    const state = loadMetaState();
    const link = state.shareLinks[token];
    const check = isShareLinkActive(link);
    if (!check.active || !link) {
      res.status(check.status).json({ error: check.error || 'This shared link is no longer active.' });
      return;
    }
    if (!link.passwordHash || !verifyPassword(password.trim(), link.passwordHash)) {
      recordSecurityEvent(state, {
        type: 'share_denied',
        summary: 'Incorrect password entered for protected share link',
      });
      saveMetaState(state);
      res.status(401).json({ error: 'Incorrect password for this link.' });
      return;
    }

    const obj = state.objects[link.fileId];
    if (!obj) {
      res.status(404).json({ error: 'Shared file no longer exists.' });
      return;
    }

    link.accessCount += 1;
    saveMetaState(state);

    const uaHash = hashUserAgent(req.headers['user-agent']);
    const exp = Date.now() + 30 * 60 * 1000;
    const viewToken = createSignedMediaToken(
      {
        fileId: obj.fileId,
        storageKey: obj.storageKey,
        mimeType: obj.mimeType,
        downloadName: obj.originalName,
        allowDownload: link.allowDownload,
        protectedView: !link.allowDownload,
        uaHash,
        dl: false,
        exp,
      },
      MEDIA_SIGNING_SECRET
    );
    const downloadUrl = link.allowDownload
      ? `/api/media/stream?token=${encodeURIComponent(
          createSignedMediaToken(
            {
              fileId: obj.fileId,
              storageKey: obj.storageKey,
              mimeType: obj.mimeType,
              downloadName: obj.originalName,
              allowDownload: true,
              uaHash,
              dl: true,
              exp,
            },
            MEDIA_SIGNING_SECRET
          )
        )}`
      : null;

    res.json({
      requiresPassword: false,
      fileName: obj.fileName,
      mimeType: obj.mimeType,
      mediaType: obj.mediaType,
      sizeBytes: obj.sizeBytes,
      allowDownload: link.allowDownload,
      protectedView: !link.allowDownload,
      expiresAt: link.expiresAt || null,
      streamUrl: `/api/media/stream?token=${encodeURIComponent(viewToken)}`,
      downloadUrl,
    });
  }
);

// ---------------------------------------------------------------------------
// Engaging Visual Feed Endpoints (Protected Streaming, No-Download Default)
// ---------------------------------------------------------------------------
const publishFeedSchema = z.object({
  postId: z.string().min(4).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  fileId: z.string().min(4).max(128).regex(/^[a-zA-Z0-9_-]+$/),
});

app.post('/api/feed/publish', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
  const parsed = publishFeedSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid feed publish request.' });
    return;
  }
  const { postId, fileId } = parsed.data;
  const state = loadMetaState();
  const obj = state.objects[fileId];
  if (!obj) {
    res.status(404).json({ error: 'Media file not found on server.' });
    return;
  }
  if (!canMutateMediaObject(obj, req.user!)) {
    res.status(403).json({ error: 'Only administrators can publish to the gallery.' });
    return;
  }

  state.feedPosts[postId] = {
    postId,
    fileId,
    ownerUid: obj.ownerUid,
    allowDownload: false, // Always view-only protected in the gallery
    createdAt: new Date().toISOString(),
  };
  saveMetaState(state);
  res.status(201).json({ ok: true, postId, allowDownload: false });
});

app.delete('/api/feed/:postId', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
  const { postId } = req.params;
  const state = loadMetaState();
  const post = state.feedPosts[postId];
  if (!post) {
    res.json({ deleted: true });
    return;
  }
  if (!canMutateFeedPost(post, req.user!)) {
    res.status(403).json({ error: 'Not authorized to remove this gallery post.' });
    return;
  }
  delete state.feedPosts[postId];
  saveMetaState(state);
  res.json({ deleted: true });
});

app.post('/api/feed/:postId/stream-url', requireAuth, (req: AuthedRequest, res: Response) => {
  const { postId } = req.params;
  const state = loadMetaState();
  const post = state.feedPosts[postId];
  // Strictly require a published feedPost for non-admin users; never leak unpublished objects via body fileId.
  if (!post && !req.user?.isAdmin) {
    res.status(404).json({ error: 'Gallery post is no longer available.' });
    return;
  }
  const fallbackFileId =
    req.user?.isAdmin && typeof req.body?.fileId === 'string' && /^[a-zA-Z0-9_-]+$/.test(req.body.fileId)
      ? req.body.fileId
      : '';
  const resolvedFileId = post?.fileId || fallbackFileId;
  const obj = resolvedFileId ? state.objects[resolvedFileId] : undefined;
  if (!obj) {
    res.status(404).json({ error: 'Gallery post is no longer available.' });
    return;
  }
  const uaHash = hashUserAgent(req.headers['user-agent']);
  const exp = Date.now() + 60 * 60 * 1000;
  const token = createSignedMediaToken(
    {
      fileId: obj.fileId,
      storageKey: obj.storageKey,
      mimeType: obj.mimeType,
      downloadName: obj.originalName,
      allowDownload: false,
      protectedView: true,
      uaHash,
      dl: false,
      exp,
    },
    MEDIA_SIGNING_SECRET
  );
  res.json({
    url: `/api/media/stream?token=${encodeURIComponent(token)}`,
    expiresAt: new Date(exp).toISOString(),
    allowDownload: false,
    protectedView: true,
    mimeType: obj.mimeType,
    sizeBytes: obj.sizeBytes,
  });
});

// ---------------------------------------------------------------------------
// Admin Server Metrics Endpoint (Strictly RBAC protected)
// ---------------------------------------------------------------------------
app.get('/api/admin/metrics', requireAuth, requireAdmin, (_req: AuthedRequest, res: Response) => {
  const state = loadMetaState();
  const objects = Object.values(state.objects);
  const totalBytesStored = objects.reduce((sum, obj) => sum + obj.sizeBytes, 0);
  const shareLinks = Object.values(state.shareLinks);
  const activeShareLinks = shareLinks.filter((l) => !l.isRevoked).length;
  const activePrivateShares = Object.values(state.privateShares).filter((p) => !p.isRevoked).length;
  const activeFeedPosts = Object.keys(state.feedPosts || {}).length;

  const supabaseStorageStatus = inspectSupabaseStorageConfiguration();

  res.json({
    totalObjects: objects.length,
    totalBytesStored,
    activeShareLinks,
    activePrivateShares,
    activeFeedPosts,
    activeChunkUploads: activeUploads.size,
    uploadsRejected: state.stats.uploadsRejected,
    quarantinedCount: state.stats.quarantinedCount,
    rateLimitHits: state.stats.rateLimitHits,
    storageDriver: supabaseStorageStatus.configured ? 'supabase-storage-ready' : objectStorage.driverName,
    cacheMode: redisCache.mode,
    maxUploadBytes: MAX_UPLOAD_CEILING_BYTES,
    recentEvents: state.securityEvents.slice(0, 30),
  });
});

// ---------------------------------------------------------------------------
// Admin Backups & Migration-Ready Exports (Strictly RBAC protected)
// ---------------------------------------------------------------------------
app.get('/api/admin/backups', requireAuth, requireAdmin, (_req: AuthedRequest, res: Response) => {
  res.json({
    driver: objectStorage.driverName,
    snapshots: listMetadataSnapshots(),
  });
});

app.post('/api/admin/backups', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
  const snapshot = createMetadataSnapshot('manual-admin');
  const state = loadMetaState();
  recordSecurityEvent(state, {
    type: 'admin_action',
    summary: `Created metadata backup snapshot: ${snapshot.fileName}`,
    actor: req.user?.email,
  });
  saveMetaState(state);
  res.status(201).json({ snapshot });
});

app.get('/api/admin/exports/storage', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
  const bundle = buildMigrationStorageExport();
  const state = loadMetaState();
  recordSecurityEvent(state, {
    type: 'admin_action',
    summary: `Exported migration-ready storage metadata (${bundle.counts.objects} objects)`,
    actor: req.user?.email,
  });
  saveMetaState(state);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="visual-vibes-storage-export-${bundle.exportedAt.slice(0, 10)}.json"`
  );
  res.json(bundle);
});

// Marketplace, Work With Us Creative Services, Real Views & Sitemap.xml
registerMarketplaceAndServiceRoutes(app, MEDIA_SIGNING_SECRET);

// JSON 404 handler for unmatched API routes (never return HTML for /api/*)
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API route not found.' });
});

// Clean JSON error handler for API routes
app.use('/api', (err: Error & { type?: string; status?: number }, _req: Request, res: Response, _next: NextFunction) => {
  if (err.type === 'entity.too.large' || err.status === 413) {
    res.status(413).json({ error: 'Upload chunk exceeded server request limit.' });
    return;
  }
  if (err.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Invalid JSON request payload.' });
    return;
  }
  logEvent('error', 'api_error', { message: err.message });
  res.status(err.status && err.status >= 400 && err.status < 600 ? err.status : 500).json({
    error: 'An unexpected server error occurred.',
  });
});

// ---------------------------------------------------------------------------
// Vite Middleware (dev) / Static Dist (production)
// ---------------------------------------------------------------------------
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distPath, {
        etag: true,
        lastModified: true,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('sw.js') || filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          } else if (/\.(js|css|woff2?|jpg|jpeg|png|webp|avif|svg|ico)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found.' });
        return;
      }
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  warmPublicCatalogCaches();

  app.listen(PORT, '0.0.0.0', () => {
    logEvent('info', 'server_started', {
      port: PORT,
      cacheMode: redisCache.mode,
      balancerMode: getLoadBalancerStatus().mode,
      supabaseStorageConfigured: inspectSupabaseStorageConfiguration().configured,
    });
  });
}

startServer().catch((err) => {
  logEvent('error', 'server_boot_failed', {
    message: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
