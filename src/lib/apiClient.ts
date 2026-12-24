import { auth } from './firebase';
import type { MediaCategory } from '../shared/mediaConfig';

async function getAuthHeaders(extra?: Record<string, string>): Promise<HeadersInit> {
  const user = auth.currentUser;
  if (!user) throw new Error('You must be signed in to complete this request.');
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    ...extra,
  };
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

    const initData = await initRes.json();
    if (!initRes.ok) {
      throw new Error(initData?.error || 'Could not initialize upload.');
    }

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
          const err = await chunkRes.json().catch(() => ({}));
          throw new Error(err?.error || `Chunk ${i + 1} failed to upload.`);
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
      signal,
    });
    const completeData = await completeRes.json();
    if (!completeRes.ok) {
      throw new Error(completeData?.error || 'File failed server verification.');
    }
    return completeData as CompletedUploadResponse;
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

export async function requestSignedMediaUrl(
  fileId: string,
  download = false,
  protectedView = false
): Promise<{ url: string; expiresAt: string; allowDownload: boolean; protectedView?: boolean; mimeType: string; sizeBytes: number }> {
  const res = await fetch(`/api/media/${encodeURIComponent(fileId)}/signed-url`, {
    method: 'POST',
    headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ download, protectedView }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to access file.');
  return data;
}

export async function deleteServerMediaBinary(fileId: string): Promise<void> {
  const res = await fetch(`/api/media/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: await getAuthHeaders(),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error || 'Unable to delete file from storage.');
  }
}

export async function createServerShareLink(params: {
  linkId: string;
  fileId: string;
  allowDownload: boolean;
  password?: string;
  expiresAt?: string;
}): Promise<{ linkId: string; token: string; isPasswordProtected: boolean; allowDownload: boolean; expiresAt: string | null }> {
  const res = await fetch('/api/shares/links', {
    method: 'POST',
    headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Failed to create share link.');
  return data;
}

export async function revokeServerShareLink(token: string): Promise<void> {
  const res = await fetch(`/api/shares/links/${encodeURIComponent(token)}/revoke`, {
    method: 'POST',
    headers: await getAuthHeaders(),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error || 'Failed to revoke share link.');
  }
}

export async function updateServerShareLink(
  token: string,
  updates: { allowDownload?: boolean; isRevoked?: boolean; expiresAt?: string; password?: string }
): Promise<{ updated: boolean; isPasswordProtected: boolean }> {
  const res = await fetch(`/api/shares/links/${encodeURIComponent(token)}/update`, {
    method: 'POST',
    headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(updates),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Failed to update share link.');
  return data;
}

export async function createServerPrivateShare(params: {
  permId: string;
  fileId: string;
  recipientEmail: string;
  permission: 'view' | 'download';
}): Promise<void> {
  const res = await fetch('/api/shares/private', {
    method: 'POST',
    headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Failed to save private share permission.');
}

export async function revokeServerPrivateShare(permId: string): Promise<void> {
  const res = await fetch(`/api/shares/private/${encodeURIComponent(permId)}/revoke`, {
    method: 'POST',
    headers: await getAuthHeaders(),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error || 'Failed to revoke private share.');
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
  const res = await fetch(`/api/share/${encodeURIComponent(token)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Share link unavailable.');
  return data;
}

export async function verifyPublicSharePassword(token: string, password: string): Promise<PublicSharePayload> {
  const res = await fetch(`/api/share/${encodeURIComponent(token)}/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Incorrect password.');
  return data;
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
  const res = await fetch('/api/admin/metrics', {
    headers: await getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Admin access required.');
  return data;
}

export async function publishToServerFeed(postId: string, fileId: string): Promise<void> {
  const res = await fetch('/api/feed/publish', {
    method: 'POST',
    headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ postId, fileId }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Could not publish media to feed.');
}

export async function deleteServerFeedPost(postId: string): Promise<void> {
  const res = await fetch(`/api/feed/${encodeURIComponent(postId)}`, {
    method: 'DELETE',
    headers: await getAuthHeaders(),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error || 'Could not remove feed post.');
  }
}

export async function requestFeedStreamUrl(
  postId: string
): Promise<{ url: string; expiresAt: string; allowDownload: boolean; protectedView: boolean; mimeType: string; sizeBytes: number }> {
  const res = await fetch(`/api/feed/${encodeURIComponent(postId)}/stream-url`, {
    method: 'POST',
    headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to stream feed media.');
  return data;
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
  const res = await fetch('/api/admin/backups', {
    headers: await getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to load backup snapshots.');
  return data;
}

export async function createAdminBackupSnapshot(): Promise<BackupSnapshotSummary> {
  const res = await fetch('/api/admin/backups', {
    method: 'POST',
    headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to create backup snapshot.');
  return data.snapshot as BackupSnapshotSummary;
}

export async function fetchAdminStorageExport(): Promise<unknown> {
  const res = await fetch('/api/admin/exports/storage', {
    headers: await getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to export storage metadata.');
  return data;
}
