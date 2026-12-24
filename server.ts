import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import helmet from 'helmet';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import { once } from 'node:events';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  MAX_IMAGE_FILE_SIZE_BYTES,
  MAX_OTHER_FILE_SIZE_BYTES,
  MAX_VIDEO_FILE_SIZE_BYTES,
  UPLOAD_CHUNK_SIZE_BYTES,
  formatBytes,
  getFormatByExtension,
  sanitizeDisplayFileName,
} from './src/shared/mediaConfig.ts';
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
  ensureStorageDirs,
  loadMetaState,
  recordSecurityEvent,
  resolveSafeChunkDir,
  resolveSafeObjectPath,
  saveMetaState,
} from './server/storageStore.ts';

// ---------------------------------------------------------------------------
// Config & Firebase Admin ID Token Verification (Zero IAM needed)
// ---------------------------------------------------------------------------
const PORT = Number(process.env.PORT || 3000);
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || BOOTSTRAP_ADMIN_EMAIL).toLowerCase().trim();
function resolveMbLimit(envValue: string | undefined, fallbackBytes: number): number {
  const parsed = Number(envValue);
  if (Number.isFinite(parsed) && parsed > 0) {
    return Math.round(parsed * 1024 * 1024);
  }
  return fallbackBytes;
}

const MAX_UPLOAD_SIZE_BY_CATEGORY: Record<'image' | 'video' | 'audio' | 'pdf', number> = {
  image: resolveMbLimit(process.env.MAX_IMAGE_UPLOAD_SIZE_MB, MAX_IMAGE_FILE_SIZE_BYTES),
  video: resolveMbLimit(process.env.MAX_VIDEO_UPLOAD_SIZE_MB, MAX_VIDEO_FILE_SIZE_BYTES),
  audio: resolveMbLimit(process.env.MAX_OTHER_UPLOAD_SIZE_MB, MAX_OTHER_FILE_SIZE_BYTES),
  pdf: resolveMbLimit(process.env.MAX_OTHER_UPLOAD_SIZE_MB, MAX_OTHER_FILE_SIZE_BYTES),
};
const MEDIA_SIGNING_SECRET =
  process.env.MEDIA_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

ensureStorageDirs();

interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  isAdmin: boolean;
}

interface AuthedRequest extends Request {
  user?: VerifiedUser;
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = header.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Missing authentication token.' });
    return;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = (decoded.email || '').toLowerCase().trim();
    const emailVerified = Boolean(decoded.email_verified);
    req.user = {
      uid: decoded.uid,
      email,
      emailVerified,
      isAdmin: emailVerified && email === ADMIN_EMAIL,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication session.' });
  }
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user?.isAdmin) {
    res.status(403).json({ error: 'Administrator access required.' });
    return;
  }
  next();
}

// ---------------------------------------------------------------------------
// Rate limiters (sliding window)
// ---------------------------------------------------------------------------
const generalLimiter = createRateLimiter(600, 60_000);
const uploadLimiter = createRateLimiter(300, 60_000);
const shareVerifyLimiter = createRateLimiter(25, 60_000);

function applyRateLimit(
  limiter: ReturnType<typeof createRateLimiter>,
  label: string
) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const key = `${label}:${req.user?.uid || req.ip || 'unknown'}`;
    const result = limiter.check(key);
    if (!result.allowed) {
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
      try {
        fs.rmSync(resolveSafeChunkDir(id), { recursive: true, force: true });
      } catch {
        // ignore cleanup error
      }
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
    crossOriginResourcePolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'no-referrer' },
  })
);

// Same-origin / explicit host CORS check on API routes (no wildcard on authed endpoints)
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host || originHost.endsWith('.run.app')) {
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

app.use('/api', applyRateLimit(generalLimiter, 'api'));

// Raw binary chunk handler BEFORE express.json()
app.put(
  '/api/media/upload/chunk/:uploadId/:index',
  requireAuth,
  applyRateLimit(uploadLimiter, 'upload_chunk'),
  express.raw({ type: 'application/octet-stream', limit: '8mb' }),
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
      const dir = resolveSafeChunkDir(uploadId);
      fs.mkdirSync(dir, { recursive: true });
      const chunkPath = path.resolve(dir, `${chunkIndex}.part`);
      if (!chunkPath.startsWith(dir + path.sep)) {
        res.status(400).json({ error: 'Invalid chunk path.' });
        return;
      }
      fs.writeFileSync(chunkPath, body);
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
  sizeBytes: z.number().int().positive(),
});

app.post(
  '/api/media/upload/init',
  requireAuth,
  applyRateLimit(uploadLimiter, 'upload_init'),
  (req: AuthedRequest, res: Response) => {
    const parsed = initUploadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid upload request metadata.' });
      return;
    }
    const { fileName, mimeType, sizeBytes } = parsed.data;
    const format = getFormatByExtension(fileName);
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
        error: 'Unsupported file extension. Allowed: JPG, JPEG, PNG, WEBP, GIF, MP4, WEBM, MOV, MP3, WAV, AAC, OGG, PDF.',
      });
      return;
    }
    const normalizedMime = mimeType.toLowerCase().trim();
    if (normalizedMime && !format.mimeTypes.includes(normalizedMime) && normalizedMime !== 'application/octet-stream') {
      const state = loadMetaState();
      state.stats.uploadsRejected += 1;
      saveMetaState(state);
      res.status(400).json({
        error: `MIME type "${normalizedMime}" does not match ${format.label} format.`,
      });
      return;
    }
    const categoryLimit = MAX_UPLOAD_SIZE_BY_CATEGORY[format.category];
    if (sizeBytes > categoryLimit) {
      const label =
        format.category === 'image'
          ? 'Image'
          : format.category === 'video'
          ? 'Video'
          : format.category === 'audio'
          ? 'Audio'
          : 'Document';
      res.status(413).json({
        error: `${label} files cannot exceed ${formatBytes(categoryLimit)}.`,
      });
      return;
    }

    const uploadId = crypto.randomUUID().replace(/-/g, '');
    const fileId = crypto.randomUUID().replace(/-/g, '');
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

    const chunkDir = resolveSafeChunkDir(uploadId);
    const storageKey = crypto.randomBytes(18).toString('hex');
    const finalPath = resolveSafeObjectPath(storageKey);

    try {
      const hash = crypto.createHash('sha256');
      let totalWritten = 0;
      let headerBuf = Buffer.alloc(0);

      const writeStream = fs.createWriteStream(finalPath);
      for (let i = 0; i < session.totalChunks; i += 1) {
        const chunkPath = path.resolve(chunkDir, `${i}.part`);
        const chunk = await fs.promises.readFile(chunkPath);
        if (headerBuf.length < 4096) {
          const needed = 4096 - headerBuf.length;
          headerBuf = Buffer.concat([headerBuf, chunk.subarray(0, needed)]);
        }
        hash.update(chunk);
        totalWritten += chunk.length;
        if (!writeStream.write(chunk)) {
          await once(writeStream, 'drain');
        }
      }
      await new Promise<void>((resolve, reject) => {
        writeStream.on('finish', () => resolve());
        writeStream.on('error', reject);
        writeStream.end();
      });

      const categoryLimit = MAX_UPLOAD_SIZE_BY_CATEGORY[session.mediaType];
      if (totalWritten > categoryLimit) {
        try {
          fs.rmSync(finalPath, { force: true });
        } catch {
          // ignore
        }
        activeUploads.delete(uploadId);
        fs.rmSync(chunkDir, { recursive: true, force: true });
        res.status(413).json({
          error: `Uploaded file exceeds the maximum allowed size (${formatBytes(categoryLimit)}).`,
        });
        return;
      }

      const sha256 = hash.digest('hex');

      // Verify actual magic-byte file signature + malware scan
      const sigResult = inspectFileSignature(headerBuf, session.mediaType, session.extension);
      const state = loadMetaState();

      if (!sigResult.valid) {
        try {
          fs.rmSync(finalPath, { force: true });
        } catch {
          // ignore
        }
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
        fs.rmSync(chunkDir, { recursive: true, force: true });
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

      state.objects[session.fileId] = {
        fileId: session.fileId,
        storageKey,
        ownerUid: session.ownerUid,
        ownerEmail: session.ownerEmail,
        fileName: session.sanitizedName,
        originalName: session.originalName,
        mimeType: session.mimeType,
        extension: session.extension,
        mediaType: session.mediaType,
        sizeBytes: totalWritten,
        sha256,
        scanStatus: 'clean',
        createdAt: new Date().toISOString(),
      };
      saveMetaState(state);

      activeUploads.delete(uploadId);
      fs.rmSync(chunkDir, { recursive: true, force: true });

      res.status(201).json({
        fileId: session.fileId,
        storageKey,
        fileName: session.sanitizedName,
        originalName: session.originalName,
        mimeType: session.mimeType,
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
      try {
        fs.rmSync(finalPath, { force: true });
      } catch {
        // ignore
      }
      try {
        fs.rmSync(chunkDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
      activeUploads.delete(uploadId);
      res.status(500).json({ error: 'Server failed while finalizing the upload.' });
    }
  }
);

app.delete('/api/media/upload/:uploadId', requireAuth, (req: AuthedRequest, res: Response) => {
  const { uploadId } = req.params;
  const session = activeUploads.get(uploadId);
  if (session && session.ownerUid !== req.user?.uid) {
    res.status(403).json({ error: 'Not authorized to cancel this upload.' });
    return;
  }
  activeUploads.delete(uploadId);
  try {
    fs.rmSync(resolveSafeChunkDir(uploadId), { recursive: true, force: true });
  } catch {
    // ignore
  }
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
  const isOwner = record.ownerUid === user.uid;
  const privateShare = Object.values(state.privateShares).find(
    (p) =>
      p.fileId === fileId &&
      !p.isRevoked &&
      user.emailVerified &&
      p.recipientEmail === user.email
  );

  if (!isOwner && !user.isAdmin && !privateShare) {
    recordSecurityEvent(state, {
      type: 'share_denied',
      summary: `Unauthorized access attempt on "${record.fileName}"`,
      actor: user.email,
    });
    saveMetaState(state);
    res.status(403).json({ error: 'You do not have permission to access this file.' });
    return;
  }

  const allowDownload = isOwner || user.isAdmin || privateShare?.permission === 'download';
  if (dl && !allowDownload) {
    res.status(403).json({ error: 'Download permission is not granted for this file.' });
    return;
  }

  const protectedView = !dl && (!allowDownload || Boolean(req.body?.protectedView));
  const exp = Date.now() + (protectedView ? 3 : 10) * 60 * 1000;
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

app.delete('/api/media/:fileId', requireAuth, (req: AuthedRequest, res: Response) => {
  const { fileId } = req.params;
  const state = loadMetaState();
  const record = state.objects[fileId];
  if (!record) {
    res.status(200).json({ deleted: true, alreadyGone: true });
    return;
  }
  if (record.ownerUid !== req.user?.uid && !req.user?.isAdmin) {
    res.status(403).json({ error: 'Not authorized to delete this file.' });
    return;
  }
  try {
    fs.rmSync(resolveSafeObjectPath(record.storageKey), { force: true });
  } catch {
    // ignore
  }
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
const PROTECTED_CHUNK_MAX_BYTES = 2 * 1024 * 1024; // 2 MB YouTube-style segment cap

app.get('/api/media/stream', (req: Request, res: Response) => {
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
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
    if (referer && host) {
      try {
        const refHost = new URL(referer).host;
        if (refHost !== host && !refHost.endsWith('.run.app')) {
          res.status(403).json({ error: 'Hotlinking protected media is not permitted.' });
          return;
        }
      } catch {
        res.status(403).json({ error: 'Invalid request origin.' });
        return;
      }
    }
  }

  let filePath: string;
  try {
    filePath = resolveSafeObjectPath(payload.storageKey);
  } catch {
    res.status(400).json({ error: 'Invalid media reference.' });
    return;
  }

  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Media binary not found.' });
    return;
  }

  const stat = fs.statSync(filePath);
  const totalSize = stat.size;
  const safeName = sanitizeDisplayFileName(payload.downloadName).replace(/"/g, '');

  res.setHeader('Content-Type', payload.mimeType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet');
  if (payload.protectedView && !payload.dl) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Content-Disposition', 'inline');
  } else {
    res.setHeader('Cache-Control', 'private, max-age=180');
    res.setHeader(
      'Content-Disposition',
      `${payload.dl ? 'attachment' : 'inline'}; filename="${safeName}"`
    );
  }

  const range = req.headers.range;
  if (range && !payload.dl) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match) {
      res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
      return;
    }
    const start = match[1] ? Number(match[1]) : 0;
    const requestedEnd = match[2] ? Math.min(Number(match[2]), totalSize - 1) : totalSize - 1;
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
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.setHeader('Content-Length', String(totalSize));
  fs.createReadStream(filePath).pipe(res);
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

app.post('/api/shares/links', requireAuth, (req: AuthedRequest, res: Response) => {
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
  if (obj.ownerUid !== req.user?.uid && !req.user?.isAdmin) {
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

app.post('/api/shares/links/:token/revoke', requireAuth, (req: AuthedRequest, res: Response) => {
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

app.post('/api/shares/links/:token/update', requireAuth, (req: AuthedRequest, res: Response) => {
  const { token } = req.params;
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
  if (typeof req.body?.allowDownload === 'boolean') link.allowDownload = req.body.allowDownload;
  if (typeof req.body?.isRevoked === 'boolean') link.isRevoked = req.body.isRevoked;
  if (typeof req.body?.expiresAt === 'string') link.expiresAt = req.body.expiresAt || undefined;
  if (typeof req.body?.password === 'string') {
    link.passwordHash = req.body.password.trim() ? hashPassword(req.body.password.trim()) : undefined;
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

app.post('/api/shares/private', requireAuth, (req: AuthedRequest, res: Response) => {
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

app.post('/api/shares/private/:permId/revoke', requireAuth, (req: AuthedRequest, res: Response) => {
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
    if (!link) {
      res.status(404).json({ error: 'This shared link does not exist.' });
      return;
    }
    if (link.isRevoked) {
      res.status(410).json({ error: 'This shared link has been revoked by its owner.' });
      return;
    }
    if (link.expiresAt && new Date(link.expiresAt).getTime() < Date.now()) {
      res.status(410).json({ error: 'This shared link has expired.' });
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
    const exp = Date.now() + 3 * 60 * 1000;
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

// Verify password on protected public link
app.post(
  '/api/share/:token/verify',
  applyRateLimit(shareVerifyLimiter, 'share_verify'),
  (req: Request, res: Response) => {
    const { token } = req.params;
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const state = loadMetaState();
    const link = state.shareLinks[token];
    if (!link || link.isRevoked) {
      res.status(410).json({ error: 'This shared link is no longer active.' });
      return;
    }
    if (link.expiresAt && new Date(link.expiresAt).getTime() < Date.now()) {
      res.status(410).json({ error: 'This shared link has expired.' });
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
    const exp = Date.now() + 3 * 60 * 1000;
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

app.post('/api/feed/publish', requireAuth, (req: AuthedRequest, res: Response) => {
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
  if (obj.ownerUid !== req.user?.uid && !req.user?.isAdmin) {
    res.status(403).json({ error: 'Only the file owner can publish to the feed.' });
    return;
  }

  state.feedPosts[postId] = {
    postId,
    fileId,
    ownerUid: obj.ownerUid,
    allowDownload: false, // Always view-only protected on feed
    createdAt: new Date().toISOString(),
  };
  saveMetaState(state);
  res.status(201).json({ ok: true, postId, allowDownload: false });
});

app.delete('/api/feed/:postId', requireAuth, (req: AuthedRequest, res: Response) => {
  const { postId } = req.params;
  const state = loadMetaState();
  const post = state.feedPosts[postId];
  if (!post) {
    res.json({ deleted: true });
    return;
  }
  if (post.ownerUid !== req.user?.uid && !req.user?.isAdmin) {
    res.status(403).json({ error: 'Not authorized to remove this feed post.' });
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
  if (!post) {
    res.status(404).json({ error: 'Feed post is no longer available.' });
    return;
  }
  const obj = state.objects[post.fileId];
  if (!obj) {
    res.status(404).json({ error: 'Underlying media binary is unavailable.' });
    return;
  }
  const uaHash = hashUserAgent(req.headers['user-agent']);
  const exp = Date.now() + 3 * 60 * 1000;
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
    recentEvents: state.securityEvents.slice(0, 30),
  });
});

// Clean error handler for API routes
app.use('/api', (err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('API Error:', err.message);
  res.status(500).json({ error: 'An unexpected server error occurred.' });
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
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VISUAL VIBES server running on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
