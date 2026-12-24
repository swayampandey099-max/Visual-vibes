import { auth } from './firebase';
import {
  cacheRemoteLocalObject,
  deleteLocalObjectByFileId,
  getLocalObjectByFileId,
  getLocalObjectByPostId,
  getOrCreateLocalBlobUrl,
  linkLocalPostToFile,
  saveLocalMediaUpload,
  unlinkLocalPost,
  type StoredLocalObject,
} from './localObjectStore';
import {
  ensureFeedMediaInCloud,
  fetchCloudMediaBlob,
  syncMediaBlobToCloud,
} from './cloudMediaSync';
import { deleteCloudSharedMedia } from './firestoreService';
import type { MediaCategory } from '../shared/mediaConfig';

let backendAvailableCache: boolean | null = null;
let backendCheckedAt = 0;
let backendProbePromise: Promise<boolean> | null = null;
const pendingCloudFetchMap = new Map<string, Promise<StoredLocalObject | null>>();

async function resolveFromLocalOrCloud(
  fileId: string,
  postId?: string
): Promise<StoredLocalObject | null> {
  if (postId) {
    const byPost = await getLocalObjectByPostId(postId);
    if (byPost) return byPost;
  }
  const byFile = await getLocalObjectByFileId(fileId);
  if (byFile) return byFile;

  const existingPromise = pendingCloudFetchMap.get(fileId);
  if (existingPromise) return existingPromise;

  const promise = (async () => {
    try {
      const remote = await fetchCloudMediaBlob(fileId);
      if (!remote) return null;
      return await cacheRemoteLocalObject({
        fileId,
        mimeType: remote.mimeType,
        mediaType: remote.mediaType,
        blob: remote.blob,
      });
    } finally {
      pendingCloudFetchMap.delete(fileId);
    }
  })();

  pendingCloudFetchMap.set(fileId, promise);
  return promise;
}

function isMissingBackendResponse(res: Response, bodyText: string): boolean {
  if (res.status !== 404) return false;
  const trimmed = bodyText.trim();
  if (!trimmed) return true;
  if (/^\s*</.test(trimmed)) return true;
  if (trimmed.toLowerCase().includes('the page could not be found')) return true;
  try {
    const parsed = JSON.parse(trimmed);
    // Express returns JSON `{ error: ... }` for application-level 404s
    return !(parsed && typeof parsed === 'object' && 'error' in parsed);
  } catch {
    return true;
  }
}

export async function probeBackendHealth(force = false): Promise<boolean> {
  const retryFalseAfterMs = 15_000;
  if (
    !force &&
    backendAvailableCache !== null &&
    (backendAvailableCache === true || Date.now() - backendCheckedAt < retryFalseAfterMs)
  ) {
    return backendAvailableCache;
  }
  if (!force && backendProbePromise) {
    return backendProbePromise;
  }

  backendProbePromise = (async () => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3500);
    try {
      const res = await fetch('/api/health', {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!res.ok) {
        backendAvailableCache = false;
        backendCheckedAt = Date.now();
        return false;
      }
      const text = await res.text();
      try {
        const json = JSON.parse(text) as { ok?: unknown };
        backendAvailableCache = json?.ok === true;
        backendCheckedAt = Date.now();
        return backendAvailableCache;
      } catch {
        backendAvailableCache = false;
        backendCheckedAt = Date.now();
        return false;
      }
    } catch {
      backendAvailableCache = false;
      backendCheckedAt = Date.now();
      return false;
    } finally {
      window.clearTimeout(timer);
      backendProbePromise = null;
    }
  })();

  return backendProbePromise;
}

export function getCachedBackendAvailability(): boolean | null {
  return backendAvailableCache;
}

async function getAuthHeaders(extra?: Record<string, string>): Promise<HeadersInit> {
  const user = auth.currentUser;
  if (!user) throw new Error('You must be signed in to complete this request.');
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    ...extra,
  };
}

/**
 * Safely parses JSON responses and produces readable error messages when a proxy,
 * gateway, or static host returns HTML or plain text instead of JSON.
 */
async function readApiJson<T = Record<string, unknown>>(
  res: Response,
  fallbackError: string
): Promise<T> {
  const text = await res.text();
  return parseApiText<T>(res, text, fallbackError);
}

function parseApiText<T = Record<string, unknown>>(
  res: Response,
  text: string,
  fallbackError: string
): T {
  let parsed: unknown = null;
  if (text.trim().length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      if (isMissingBackendResponse(res, text)) {
        backendAvailableCache = false;
        throw new Error(
          'The media server is unavailable on this static preview URL. Open the live Workspace URL or Publish the app.'
        );
      }
      const isHtml = /^\s*</.test(text);
      if (isHtml) {
        throw new Error(
          `Upload server returned an unexpected response (HTTP ${res.status}). Make sure the app is running with its backend server.`
        );
      }
      throw new Error(
        `Server returned an invalid response (HTTP ${res.status}): ${text.slice(0, 120)}`
      );
    }
  }
  if (!res.ok) {
    const msg =
      parsed &&
      typeof parsed === 'object' &&
      'error' in parsed &&
      typeof (parsed as { error?: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : `${fallbackError} (HTTP ${res.status})`;
    throw new Error(msg);
  }
  return (parsed ?? {}) as T;
}

export interface CompletedUploadResponse {
  fileId: string;
  storageKey: string;
  fileName: string;
  originalName: string;
  mimeType: string;
  extension: string;
  mediaType: MediaCategory;
  sizeBytes: number;
  sha256: string;
  scanStatus: 'clean';
  status: 'ready';
  isDuplicate: boolean;
  duplicateFileName: string | null;
}

export class UploadPausedError extends Error {
  constructor(
    public readonly uploadId: string,
    public readonly chunkSizeBytes: number,
    public readonly totalChunks: number,
    public readonly nextChunkIndex: number,
    public readonly bytesUploaded: number
  ) {
    super('Upload paused.');
    this.name = 'UploadPausedError';
  }
}

export async function uploadFileChunked(params: {
  file: File;
  signal: AbortSignal;
  isPaused?: () => boolean;
  resumeState?: {
    uploadId: string;
    chunkSizeBytes: number;
    totalChunks: number;
    nextChunkIndex: number;
  };
  onInit?: (info: { uploadId: string; chunkSizeBytes: number; totalChunks: number }) => void;
  onProgress: (bytesUploaded: number, status: 'uploading' | 'processing', nextChunkIndex: number) => void;
}): Promise<CompletedUploadResponse> {
  const { file, signal, isPaused, resumeState, onInit, onProgress } = params;

  const hasBackend = await probeBackendHealth();
  if (!hasBackend) {
    const saved = await saveLocalMediaUpload({
      file,
      signal,
      onProgress: (bytesUploaded, status) => onProgress(bytesUploaded, status, 1),
    });
    const uid = auth.currentUser?.uid || '';
    if (uid) {
      void syncMediaBlobToCloud({
        fileId: saved.fileId,
        ownerId: uid,
        blob: file,
        mimeType: saved.mimeType,
        mediaType: saved.mediaType,
        isPublicFeed: false,
      }).catch(() => undefined);
    }
    return saved;
  }

  let uploadId = resumeState?.uploadId || '';
  let chunkSizeBytes = resumeState?.chunkSizeBytes || 0;
  let totalChunks = resumeState?.totalChunks || 0;
  let startChunk = resumeState?.nextChunkIndex || 0;

  if (!uploadId) {
    const initRes = await fetch('/api/media/upload/init', {
      method: 'POST',
      headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
      }),
      signal,
    });

    const initText = await initRes.text();
    if (isMissingBackendResponse(initRes, initText)) {
      backendAvailableCache = false;
      backendCheckedAt = Date.now();
      const saved = await saveLocalMediaUpload({
        file,
        signal,
        onProgress: (bytesUploaded, status) => onProgress(bytesUploaded, status, 1),
      });
      const uid = auth.currentUser?.uid || '';
      if (uid) {
        void syncMediaBlobToCloud({
          fileId: saved.fileId,
          ownerId: uid,
          blob: file,
          mimeType: saved.mimeType,
          mediaType: saved.mediaType,
          isPublicFeed: false,
        }).catch(() => undefined);
      }
      return saved;
    }

    const initData = parseApiText<{
      uploadId: string;
      chunkSizeBytes: number;
      totalChunks: number;
    }>(initRes, initText, 'Could not initialize upload.');

    uploadId = initData.uploadId;
    chunkSizeBytes = initData.chunkSizeBytes;
    totalChunks = initData.totalChunks;
    startChunk = 0;
    onInit?.({ uploadId, chunkSizeBytes, totalChunks });
  }

  let uploaded = Math.min(file.size, startChunk * chunkSizeBytes);
  try {
    for (let i = startChunk; i < totalChunks; i += 1) {
      if (isPaused?.()) {
        throw new UploadPausedError(uploadId, chunkSizeBytes, totalChunks, i, uploaded);
      }
      if (signal.aborted) {
        await fetch(`/api/media/upload/${uploadId}`, {
          method: 'DELETE',
          headers: await getAuthHeaders(),
        }).catch(() => undefined);
        throw new Error('Upload cancelled.');
      }
      const start = i * chunkSizeBytes;
      const end = Math.min(start + chunkSizeBytes, file.size);
      const chunkBlob = file.slice(start, end);
      const chunkBuffer = await chunkBlob.arrayBuffer();

      let attempt = 0;
      let chunkOk = false;
      while (attempt < 2 && !chunkOk) {
        attempt += 1;
        const chunkRes = await fetch(`/api/media/upload/chunk/${uploadId}/${i}`, {
          method: 'PUT',
          headers: await getAuthHeaders({ 'Content-Type': 'application/octet-stream' }),
          body: chunkBuffer,
          signal,
        });
        if (chunkRes.ok) {
          chunkOk = true;
        } else if (attempt >= 2) {
          await readApiJson(chunkRes, `Chunk ${i + 1} failed to upload.`);
        }
      }

      uploaded = end;
      onProgress(uploaded, 'uploading', i + 1);
    }

    if (isPaused?.()) {
      throw new UploadPausedError(uploadId, chunkSizeBytes, totalChunks, totalChunks, uploaded);
    }

    onProgress(file.size, 'processing', totalChunks);

    const completeRes = await fetch(`/api/media/upload/complete/${uploadId}`, {
      method: 'POST',
      headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({}),
      signal,
    });
    const completeData = await readApiJson<CompletedUploadResponse>(
      completeRes,
      'File failed server verification.'
    );
    const uid = auth.currentUser?.uid || '';
    if (uid && completeData.mediaType === 'image') {
      void syncMediaBlobToCloud({
        fileId: completeData.fileId,
        ownerId: uid,
        blob: file,
        mimeType: completeData.mimeType,
        mediaType: completeData.mediaType,
        isPublicFeed: false,
      }).catch(() => undefined);
    }
    return completeData;
  } catch (err) {
    if (err instanceof UploadPausedError) {
      throw err;
    }
    if (signal.aborted && !isPaused?.()) {
      await fetch(`/api/media/upload/${uploadId}`, {
        method: 'DELETE',
        headers: await getAuthHeaders(),
      }).catch(() => undefined);
    }
    throw err;
  }
}

function buildLocalStreamResponse(
  localObj: StoredLocalObject,
  download: boolean,
  protectedView: boolean
) {
  return {
    url: getOrCreateLocalBlobUrl(localObj),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    allowDownload: true,
    protectedView: !download && protectedView,
    mimeType: localObj.mimeType,
    sizeBytes: localObj.sizeBytes,
  };
}

export async function requestSignedMediaUrl(
  fileId: string,
  download = false,
  protectedView = false
): Promise<{
  url: string;
  expiresAt: string;
  allowDownload: boolean;
  protectedView?: boolean;
  mimeType: string;
  sizeBytes: number;
}> {
  const hasBackend = await probeBackendHealth();
  if (!hasBackend) {
    const localOrCloud = await resolveFromLocalOrCloud(fileId);
    if (localOrCloud) {
      return buildLocalStreamResponse(localOrCloud, download, protectedView);
    }
    throw new Error(
      'This file could not be loaded on this device yet. Try refreshing in a moment.'
    );
  }

  const res = await fetch(`/api/media/${encodeURIComponent(fileId)}/signed-url`, {
    method: 'POST',
    headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ download, protectedView }),
  });

  if (res.status === 404) {
    const localOrCloud = await resolveFromLocalOrCloud(fileId);
    if (localOrCloud) {
      return buildLocalStreamResponse(localOrCloud, download, protectedView);
    }
  }

  return readApiJson(res, 'Unable to access file.');
}

export async function deleteServerMediaBinary(fileId: string): Promise<void> {
  await deleteLocalObjectByFileId(fileId);
  await deleteCloudSharedMedia(fileId).catch(() => undefined);
  const hasBackend = await probeBackendHealth();
  if (!hasBackend) return;

  const res = await fetch(`/api/media/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: await getAuthHeaders(),
  });
  const text = await res.text();
  if (isMissingBackendResponse(res, text)) {
    backendAvailableCache = false;
    backendCheckedAt = Date.now();
    return;
  }
  if (!res.ok) {
    parseApiText(res, text, 'Unable to delete file from storage.');
  }
}

export async function createServerShareLink(params: {
  linkId: string;
  fileId: string;
  allowDownload: boolean;
  password?: string;
  expiresAt?: string;
}): Promise<{
  linkId: string;
  token: string;
  isPasswordProtected: boolean;
  allowDownload: boolean;
  expiresAt: string | null;
}> {
  const hasBackend = await probeBackendHealth();
  if (!hasBackend) {
    throw new Error(
      'Public share links require the full-stack server. Open the live Workspace URL or Publish the app to generate shareable links.'
    );
  }
  const res = await fetch('/api/shares/links', {
    method: 'POST',
    headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  return readApiJson(res, 'Failed to create share link.');
}

export async function revokeServerShareLink(token: string): Promise<void> {
  const hasBackend = await probeBackendHealth();
  if (!hasBackend) return;

  const res = await fetch(`/api/shares/links/${encodeURIComponent(token)}/revoke`, {
    method: 'POST',
    headers: await getAuthHeaders(),
  });
  const text = await res.text();
  if (isMissingBackendResponse(res, text)) {
    backendAvailableCache = false;
    return;
  }
  if (!res.ok) {
    parseApiText(res, text, 'Failed to revoke share link.');
  }
}

export async function updateServerShareLink(
  token: string,
  updates: { allowDownload?: boolean; isRevoked?: boolean; expiresAt?: string; password?: string }
): Promise<{ updated: boolean; isPasswordProtected: boolean }> {
  const hasBackend = await probeBackendHealth();
  if (!hasBackend) {
    throw new Error(
      'Updating public share links requires the full-stack server.'
    );
  }
  const res = await fetch(`/api/shares/links/${encodeURIComponent(token)}/update`, {
    method: 'POST',
    headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(updates),
  });
  return readApiJson(res, 'Failed to update share link.');
}

export async function createServerPrivateShare(params: {
  permId: string;
  fileId: string;
  recipientEmail: string;
  permission: 'view' | 'download';
}): Promise<void> {
  const hasBackend = await probeBackendHealth();
  if (!hasBackend) return;

  const res = await fetch('/api/shares/private', {
    method: 'POST',
    headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  const text = await res.text();
  if (isMissingBackendResponse(res, text)) {
    backendAvailableCache = false;
    return;
  }
  parseApiText(res, text, 'Failed to save private share permission.');
}

export async function revokeServerPrivateShare(permId: string): Promise<void> {
  const hasBackend = await probeBackendHealth();
  if (!hasBackend) return;

  const res = await fetch(`/api/shares/private/${encodeURIComponent(permId)}/revoke`, {
    method: 'POST',
    headers: await getAuthHeaders(),
  });
  const text = await res.text();
  if (isMissingBackendResponse(res, text)) {
    backendAvailableCache = false;
    return;
  }
  if (!res.ok) {
    parseApiText(res, text, 'Failed to revoke private share.');
  }
}

export interface PublicSharePayload {
  requiresPassword: boolean;
  fileName: string;
  mimeType?: string;
  mediaType: MediaCategory;
  sizeBytes: number;
  allowDownload: boolean;
  protectedView?: boolean;
  expiresAt: string | null;
  streamUrl?: string;
  downloadUrl?: string | null;
}

export async function fetchPublicShareMeta(token: string): Promise<PublicSharePayload> {
  const hasBackend = await probeBackendHealth();
  if (!hasBackend) {
    throw new Error(
      'Public share links require the full-stack server. Open the live Workspace URL or Publish the app to view shared links.'
    );
  }
  const res = await fetch(`/api/share/${encodeURIComponent(token)}`);
  return readApiJson(res, 'Share link unavailable.');
}

export async function verifyPublicSharePassword(token: string, password: string): Promise<PublicSharePayload> {
  const hasBackend = await probeBackendHealth();
  if (!hasBackend) {
    throw new Error('Public share links require the full-stack server.');
  }
  const res = await fetch(`/api/share/${encodeURIComponent(token)}/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  return readApiJson(res, 'Incorrect password.');
}

export interface AdminServerMetrics {
  totalObjects: number;
  totalBytesStored: number;
  activeShareLinks: number;
  activePrivateShares: number;
  activeChunkUploads: number;
  uploadsRejected: number;
  quarantinedCount: number;
  rateLimitHits: number;
  recentEvents: {
    id: string;
    timestamp: string;
    type: string;
    summary: string;
    actor?: string;
  }[];
}

export async function fetchAdminServerMetrics(): Promise<AdminServerMetrics> {
  const hasBackend = await probeBackendHealth();
  if (!hasBackend) {
    return {
      totalObjects: 0,
      totalBytesStored: 0,
      activeShareLinks: 0,
      activePrivateShares: 0,
      activeChunkUploads: 0,
      uploadsRejected: 0,
      quarantinedCount: 0,
      rateLimitHits: 0,
      recentEvents: [
        {
          id: 'static-preview',
          timestamp: new Date().toISOString(),
          type: 'info',
          summary: 'Running in browser-local preview mode without the Express storage server.',
        },
      ],
    };
  }
  const res = await fetch('/api/admin/metrics', {
    headers: await getAuthHeaders(),
  });
  return readApiJson(res, 'Admin access required.');
}

export async function publishToServerFeed(postId: string, fileId: string): Promise<void> {
  const hasBackend = await probeBackendHealth();
  const ownerUid = auth.currentUser?.uid || '';

  if (!hasBackend) {
    const localObj = await getLocalObjectByFileId(fileId);
    if (!localObj) {
      const synced = await ensureFeedMediaInCloud({ fileId, ownerId: ownerUid });
      if (!synced) {
        throw new Error('Media binary not found on this device. Upload this file again before sharing.');
      }
      return;
    }
    await linkLocalPostToFile(postId, fileId, ownerUid);
    const synced = await ensureFeedMediaInCloud({
      fileId,
      ownerId: ownerUid,
      localBlob: localObj.blob,
      mimeType: localObj.mimeType,
      mediaType: localObj.mediaType,
    });
    if (!synced) {
      throw new Error(
        'This file is too large for browser-only cloud sharing (max 14 MB for video/audio/PDF without the media server). Please upload a smaller clip or image.'
      );
    }
    return;
  }

  const res = await fetch('/api/feed/publish', {
    method: 'POST',
    headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ postId, fileId }),
  });

  if (res.status === 404) {
    const localObj = await getLocalObjectByFileId(fileId);
    if (localObj) {
      await linkLocalPostToFile(postId, fileId, ownerUid);
      const synced = await ensureFeedMediaInCloud({
        fileId,
        ownerId: ownerUid,
        localBlob: localObj.blob,
        mimeType: localObj.mimeType,
        mediaType: localObj.mediaType,
      });
      if (synced) return;
    }
  }

  await readApiJson(res, 'Could not publish media to feed.');

  // Also ensure cloud copy exists so viewers on static shared previews can see posts seamlessly
  if (ownerUid) {
    const localObj = await getLocalObjectByFileId(fileId);
    if (localObj) {
      void ensureFeedMediaInCloud({
        fileId,
        ownerId: ownerUid,
        localBlob: localObj.blob,
        mimeType: localObj.mimeType,
        mediaType: localObj.mediaType,
      }).catch(() => undefined);
    } else {
      void (async () => {
        const alreadyCloud = await ensureFeedMediaInCloud({ fileId, ownerId: ownerUid });
        if (alreadyCloud) return;
        const signed = await requestSignedMediaUrl(fileId, false, false).catch(() => null);
        if (!signed || signed.sizeBytes > 14 * 1024 * 1024) return;
        const blobRes = await fetch(signed.url, { credentials: 'same-origin' });
        if (!blobRes.ok) return;
        const blob = await blobRes.blob();
        const cat: MediaCategory = signed.mimeType.startsWith('video/')
          ? 'video'
          : signed.mimeType.startsWith('audio/')
          ? 'audio'
          : signed.mimeType.includes('pdf')
          ? 'pdf'
          : 'image';
        await ensureFeedMediaInCloud({
          fileId,
          ownerId: ownerUid,
          localBlob: blob,
          mimeType: signed.mimeType,
          mediaType: cat,
        });
      })().catch(() => undefined);
    }
  }
}

export async function deleteServerFeedPost(postId: string): Promise<void> {
  await unlinkLocalPost(postId);
  const hasBackend = await probeBackendHealth();
  if (!hasBackend) return;

  const res = await fetch(`/api/feed/${encodeURIComponent(postId)}`, {
    method: 'DELETE',
    headers: await getAuthHeaders(),
  });
  const text = await res.text();
  if (isMissingBackendResponse(res, text)) {
    backendAvailableCache = false;
    backendCheckedAt = Date.now();
    return;
  }
  if (!res.ok) {
    parseApiText(res, text, 'Could not remove feed post.');
  }
}

export async function requestFeedStreamUrl(
  postId: string,
  fileId?: string
): Promise<{
  url: string;
  expiresAt: string;
  allowDownload: boolean;
  protectedView: boolean;
  mimeType: string;
  sizeBytes: number;
}> {
  const resolveAny = async () => {
    if (fileId) {
      return resolveFromLocalOrCloud(fileId, postId);
    }
    return getLocalObjectByPostId(postId);
  };

  const hasBackend = await probeBackendHealth();
  if (!hasBackend) {
    const obj = await resolveAny();
    if (obj) {
      return {
        url: getOrCreateLocalBlobUrl(obj),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        allowDownload: false,
        protectedView: true,
        mimeType: obj.mimeType,
        sizeBytes: obj.sizeBytes,
      };
    }
    throw new Error('Preview is temporarily unavailable for this post.');
  }

  try {
    const res = await fetch(`/api/feed/${encodeURIComponent(postId)}/stream-url`, {
      method: 'POST',
      headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ fileId }),
    });

    if (res.ok) {
      return readApiJson(res, 'Unable to stream feed media.');
    }

    const obj = await resolveAny();
    if (obj) {
      return {
        url: getOrCreateLocalBlobUrl(obj),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        allowDownload: false,
        protectedView: true,
        mimeType: obj.mimeType,
        sizeBytes: obj.sizeBytes,
      };
    }

    return readApiJson(res, 'Unable to stream feed media.');
  } catch (err) {
    const obj = await resolveAny();
    if (obj) {
      return {
        url: getOrCreateLocalBlobUrl(obj),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        allowDownload: false,
        protectedView: true,
        mimeType: obj.mimeType,
        sizeBytes: obj.sizeBytes,
      };
    }
    throw err;
  }
}

export interface BackupSnapshotSummary {
  fileName: string;
  createdAt: string;
  reason: string;
  sizeBytes: number;
  checksumSha256: string;
  objectCount: number;
}

export async function fetchAdminBackups(): Promise<{
  driver: string;
  snapshots: BackupSnapshotSummary[];
}> {
  const hasBackend = await probeBackendHealth();
  if (!hasBackend) {
    return { driver: 'browser-local-preview', snapshots: [] };
  }
  const res = await fetch('/api/admin/backups', {
    headers: await getAuthHeaders(),
  });
  return readApiJson(res, 'Unable to load backup snapshots.');
}

export async function createAdminBackupSnapshot(): Promise<BackupSnapshotSummary> {
  const hasBackend = await probeBackendHealth();
  if (!hasBackend) {
    throw new Error('Server backup snapshots require the full-stack backend server.');
  }
  const res = await fetch('/api/admin/backups', {
    method: 'POST',
    headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({}),
  });
  const data = await readApiJson<{ snapshot: BackupSnapshotSummary }>(
    res,
    'Unable to create backup snapshot.'
  );
  return data.snapshot;
}

export async function fetchAdminStorageExport(): Promise<unknown> {
  const hasBackend = await probeBackendHealth();
  if (!hasBackend) {
    throw new Error('Storage manifest export requires the full-stack backend server.');
  }
  const res = await fetch('/api/admin/exports/storage', {
    headers: await getAuthHeaders(),
  });
  return readApiJson(res, 'Unable to export storage metadata.');
}
