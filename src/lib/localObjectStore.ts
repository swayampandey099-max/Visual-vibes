import { auth } from './firebase';
import { createObjectStorageKey, createStableId } from '../shared/ids';
import {
  formatBytes,
  getFormatByExtension,
  getMaxFileSizeBytes,
  isMimeCompatibleWithCategory,
  sanitizeDisplayFileName,
  type MediaCategory,
} from '../shared/mediaConfig';
import { inspectMediaSignature } from '../shared/mediaSecurityCore';

const DB_NAME = 'visual_vibes_object_store';
const DB_VERSION = 1;
const OBJECTS_STORE = 'objects';
const POST_LINKS_STORE = 'postLinks';

export interface StoredLocalObject {
  fileId: string;
  storageKey: string;
  ownerUid: string;
  fileName: string;
  originalName: string;
  mimeType: string;
  extension: string;
  mediaType: MediaCategory;
  sizeBytes: number;
  sha256: string;
  blob: Blob;
  createdAt: number;
}

interface StoredPostLink {
  postId: string;
  fileId: string;
  ownerUid: string;
  createdAt: number;
}

const activeBlobUrls = new Map<string, string>();

function openStoreDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Browser storage (IndexedDB) is unavailable in this environment.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(OBJECTS_STORE)) {
        const objStore = db.createObjectStore(OBJECTS_STORE, { keyPath: 'fileId' });
        objStore.createIndex('storageKey', 'storageKey', { unique: true });
        objStore.createIndex('ownerUid', 'ownerUid', { unique: false });
      }
      if (!db.objectStoreNames.contains(POST_LINKS_STORE)) {
        const postStore = db.createObjectStore(POST_LINKS_STORE, { keyPath: 'postId' });
        postStore.createIndex('fileId', 'fileId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(req.error || new Error('Could not open local browser media storage.'));
  });
}

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Local storage operation failed.'));
  });
}

function toHex(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

async function computeFileSha256(file: File): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      // Hash full bytes up to 64 MB; for huge videos hash head + tail + byte length to avoid memory spikes
      if (file.size <= 64 * 1024 * 1024) {
        const buf = await file.arrayBuffer();
        const digest = await crypto.subtle.digest('SHA-256', buf);
        return toHex(digest);
      }
      const head = await file.slice(0, 4 * 1024 * 1024).arrayBuffer();
      const tail = await file.slice(Math.max(0, file.size - 4 * 1024 * 1024)).arrayBuffer();
      const sizeBytes = new TextEncoder().encode(`:${file.size}:${file.name}`);
      const combined = new Uint8Array(head.byteLength + tail.byteLength + sizeBytes.byteLength);
      combined.set(new Uint8Array(head), 0);
      combined.set(new Uint8Array(tail), head.byteLength);
      combined.set(sizeBytes, head.byteLength + tail.byteLength);
      const digest = await crypto.subtle.digest('SHA-256', combined.buffer);
      return toHex(digest);
    } catch {
      // Fall through to deterministic fallback below
    }
  }
  return `${file.size.toString(16).padStart(16, '0')}${Date.now().toString(16).padStart(48, '0')}`.slice(0, 64);
}

export async function saveLocalMediaUpload(params: {
  file: File;
  signal: AbortSignal;
  onProgress: (bytesUploaded: number, status: 'uploading' | 'processing') => void;
}): Promise<{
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
}> {
  const { file, signal, onProgress } = params;
  const user = auth.currentUser;
  if (!user) throw new Error('You must be signed in to upload media.');

  const format = getFormatByExtension(file.name, file.type);
  if (!format) {
    throw new Error(
      'Unsupported file format. Supported: JPG, JPEG, PNG, WEBP, GIF, AVIF, BMP, MP4, WEBM, MOV, M4V, MKV, MP3, WAV, AAC, M4A, OGG, FLAC, PDF.'
    );
  }
  const normalizedMime = (file.type || '').toLowerCase().trim();
  if (!isMimeCompatibleWithCategory(normalizedMime, format.category)) {
    throw new Error(`MIME type "${normalizedMime}" is not compatible with ${format.label} media.`);
  }

  const categoryLimit = getMaxFileSizeBytes(format.category);
  if (file.size <= 0) {
    throw new Error('Cannot upload an empty file.');
  }
  if (file.size > categoryLimit) {
    throw new Error(`File exceeds maximum allowed size (${formatBytes(categoryLimit)}).`);
  }
  if (signal.aborted) {
    throw new Error('Upload cancelled.');
  }

  onProgress(Math.round(file.size * 0.25), 'uploading');

  const headerBuf = new Uint8Array(await file.slice(0, 8192).arrayBuffer());
  const sigResult = inspectMediaSignature(headerBuf, format.category, format.ext);
  if (!sigResult.valid) {
    throw new Error(sigResult.reason || 'File failed security validation.');
  }

  if (signal.aborted) {
    throw new Error('Upload cancelled.');
  }
  onProgress(Math.round(file.size * 0.75), 'uploading');

  const sha256 = await computeFileSha256(file);
  if (signal.aborted) {
    throw new Error('Upload cancelled.');
  }

  onProgress(file.size, 'processing');

  const fileId = createStableId('fil');
  const storageKey = createObjectStorageKey();
  const sanitizedName = sanitizeDisplayFileName(file.name);
  const resolvedMime =
    sigResult.detectedMime ||
    (format.mimeTypes.includes(normalizedMime) ? normalizedMime : format.mimeTypes[0]);

  const db = await openStoreDb();
  const tx = db.transaction([OBJECTS_STORE], 'readwrite');
  const store = tx.objectStore(OBJECTS_STORE);
  const ownerIndex = store.index('ownerUid');
  const existingForOwner = (await idbRequest(ownerIndex.getAll(user.uid))) as StoredLocalObject[];
  const existingDup = existingForOwner.find((item) => item.sha256 === sha256);

  const record: StoredLocalObject = {
    fileId,
    storageKey,
    ownerUid: user.uid,
    fileName: sanitizedName,
    originalName: sanitizedName,
    mimeType: resolvedMime,
    extension: format.ext,
    mediaType: format.category,
    sizeBytes: file.size,
    sha256,
    blob: file,
    createdAt: Date.now(),
  };

  await idbRequest(store.put(record));

  return {
    fileId,
    storageKey,
    fileName: sanitizedName,
    originalName: sanitizedName,
    mimeType: resolvedMime,
    extension: format.ext,
    mediaType: format.category,
    sizeBytes: file.size,
    sha256,
    scanStatus: 'clean',
    status: 'ready',
    isDuplicate: Boolean(existingDup),
    duplicateFileName: existingDup?.fileName || null,
  };
}

export async function getLocalObjectByFileId(fileId: string): Promise<StoredLocalObject | null> {
  try {
    const db = await openStoreDb();
    const tx = db.transaction([OBJECTS_STORE], 'readonly');
    const record = (await idbRequest(tx.objectStore(OBJECTS_STORE).get(fileId))) as
      | StoredLocalObject
      | undefined;
    return record || null;
  } catch {
    return null;
  }
}

export function getOrCreateLocalBlobUrl(record: StoredLocalObject): string {
  const existing = activeBlobUrls.get(record.fileId);
  if (existing) return existing;
  const url = URL.createObjectURL(record.blob);
  activeBlobUrls.set(record.fileId, url);
  return url;
}

export async function cacheRemoteLocalObject(params: {
  fileId: string;
  ownerUid?: string;
  fileName?: string;
  mimeType: string;
  mediaType: MediaCategory;
  blob: Blob;
}): Promise<StoredLocalObject> {
  const record: StoredLocalObject = {
    fileId: params.fileId,
    storageKey: `remote_${params.fileId}`,
    ownerUid: params.ownerUid || 'shared',
    fileName: params.fileName || params.fileId,
    originalName: params.fileName || params.fileId,
    mimeType: params.mimeType,
    extension: '',
    mediaType: params.mediaType,
    sizeBytes: params.blob.size,
    sha256: '',
    blob: params.blob,
    createdAt: Date.now(),
  };
  try {
    const db = await openStoreDb();
    const tx = db.transaction([OBJECTS_STORE], 'readwrite');
    await idbRequest(tx.objectStore(OBJECTS_STORE).put(record));
  } catch {
    // Even if IndexedDB quota rejects, still return in-memory record for URL creation
  }
  return record;
}

export async function deleteLocalObjectByFileId(fileId: string): Promise<void> {
  const cachedUrl = activeBlobUrls.get(fileId);
  if (cachedUrl) {
    URL.revokeObjectURL(cachedUrl);
    activeBlobUrls.delete(fileId);
  }
  try {
    const db = await openStoreDb();
    const tx = db.transaction([OBJECTS_STORE, POST_LINKS_STORE], 'readwrite');
    tx.objectStore(OBJECTS_STORE).delete(fileId);
    const postIdx = tx.objectStore(POST_LINKS_STORE).index('fileId');
    const linked = (await idbRequest(postIdx.getAll(fileId))) as StoredPostLink[];
    for (const link of linked) {
      tx.objectStore(POST_LINKS_STORE).delete(link.postId);
    }
  } catch {
    // Ignore cleanup errors in browser storage
  }
}

export async function linkLocalPostToFile(postId: string, fileId: string, ownerUid: string): Promise<void> {
  const db = await openStoreDb();
  const tx = db.transaction([POST_LINKS_STORE], 'readwrite');
  const link: StoredPostLink = {
    postId,
    fileId,
    ownerUid,
    createdAt: Date.now(),
  };
  await idbRequest(tx.objectStore(POST_LINKS_STORE).put(link));
}

export async function unlinkLocalPost(postId: string): Promise<void> {
  try {
    const db = await openStoreDb();
    const tx = db.transaction([POST_LINKS_STORE], 'readwrite');
    await idbRequest(tx.objectStore(POST_LINKS_STORE).delete(postId));
  } catch {
    // Ignore cleanup errors
  }
}

export async function getLocalObjectByPostId(postId: string): Promise<StoredLocalObject | null> {
  try {
    const db = await openStoreDb();
    const tx = db.transaction([POST_LINKS_STORE, OBJECTS_STORE], 'readonly');
    const link = (await idbRequest(tx.objectStore(POST_LINKS_STORE).get(postId))) as
      | StoredPostLink
      | undefined;
    if (!link) return null;
    const obj = (await idbRequest(tx.objectStore(OBJECTS_STORE).get(link.fileId))) as
      | StoredLocalObject
      | undefined;
    return obj || null;
  } catch {
    return null;
  }
}
