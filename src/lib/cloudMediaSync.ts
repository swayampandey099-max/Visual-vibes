import {
  loadCloudSharedMediaBlob,
  markCloudSharedMediaPublic,
  saveCloudSharedMedia,
} from './firestoreService';
import type { MediaCategory } from '../shared/mediaConfig';

const MAX_CLOUD_SYNC_BYTES = 44 * 1024 * 1024;
const TARGET_IMAGE_DIRECT_BYTES = 1.5 * 1024 * 1024;

async function optimizeImageForCloudShare(
  blob: Blob,
  mimeType: string
): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  const raw = new Uint8Array(await blob.arrayBuffer());
  // Keep small images and animated GIFs untouched
  if (raw.byteLength <= TARGET_IMAGE_DIRECT_BYTES || mimeType === 'image/gif') {
    if (raw.byteLength <= MAX_CLOUD_SYNC_BYTES) {
      return { bytes: raw, mimeType };
    }
    return null;
  }

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return raw.byteLength <= MAX_CLOUD_SYNC_BYTES ? { bytes: raw, mimeType } : null;
  }

  const objUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = objUrl;
    });

    const maxEdge = 1600;
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 800) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 600) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return raw.byteLength <= MAX_CLOUD_SYNC_BYTES ? { bytes: raw, mimeType } : null;
    }
    ctx.drawImage(img, 0, 0, width, height);

    const outMime = mimeType === 'image/png' ? 'image/webp' : 'image/jpeg';
    const outBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, outMime, 0.84);
    });
    if (!outBlob) {
      return raw.byteLength <= MAX_CLOUD_SYNC_BYTES ? { bytes: raw, mimeType } : null;
    }
    const optimized = new Uint8Array(await outBlob.arrayBuffer());
    if (optimized.byteLength <= MAX_CLOUD_SYNC_BYTES) {
      return { bytes: optimized, mimeType: outBlob.type || outMime };
    }
    return null;
  } catch {
    return raw.byteLength <= MAX_CLOUD_SYNC_BYTES ? { bytes: raw, mimeType } : null;
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

export async function syncMediaBlobToCloud(params: {
  fileId: string;
  ownerId: string;
  blob: Blob;
  mimeType: string;
  mediaType: MediaCategory;
  isPublicFeed: boolean;
}): Promise<boolean> {
  const { fileId, ownerId, blob, mimeType, mediaType, isPublicFeed } = params;
  if (!ownerId) return false;

  if (mediaType === 'image') {
    const prepared = await optimizeImageForCloudShare(blob, mimeType);
    if (!prepared) return false;
    await saveCloudSharedMedia({
      fileId,
      ownerId,
      mimeType: prepared.mimeType,
      mediaType,
      bytes: prepared.bytes,
      isPublicFeed,
    });
    return true;
  }

  if (blob.size > MAX_CLOUD_SYNC_BYTES) {
    return false;
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  await saveCloudSharedMedia({
    fileId,
    ownerId,
    mimeType,
    mediaType,
    bytes,
    isPublicFeed,
  });
  return true;
}

export async function ensureFeedMediaInCloud(params: {
  fileId: string;
  ownerId: string;
  localBlob?: Blob | null;
  mimeType?: string;
  mediaType?: MediaCategory;
}): Promise<boolean> {
  const marked = await markCloudSharedMediaPublic(params.fileId);
  if (marked) return true;
  if (params.localBlob && params.mimeType && params.mediaType) {
    try {
      return await syncMediaBlobToCloud({
        fileId: params.fileId,
        ownerId: params.ownerId,
        blob: params.localBlob,
        mimeType: params.mimeType,
        mediaType: params.mediaType,
        isPublicFeed: true,
      });
    } catch {
      return false;
    }
  }
  return false;
}

export async function fetchCloudMediaBlob(fileId: string) {
  return loadCloudSharedMediaBlob(fileId);
}
