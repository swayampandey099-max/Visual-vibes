import { auth } from './firebase';
import { createObjectStorageKey, createStableId } from '../shared/ids';
import {
  formatBytes,
  getFormatByExtension,
  getMaxFileSizeBytes,
  sanitizeDisplayFileName,
  type MediaCategory,
} from '../shared/mediaConfig';

const DB_NAME = 'visual_vibes_object_store';
const DB_VERSION = 1;
const OBJECTS_STORE = 'objects';
const POST_LINKS_STORE = 'postLinks';
const EICAR_TEST_SIGNATURE =
  'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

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

function asciiAt(bytes: Uint8Array, start: number, end: number): string {
  if (bytes.length < end) return '';
  let out = '';
  for (let i = start; i < end; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function bytesEqual(bytes: Uint8Array, offset: number, sig: number[]): boolean {
  if (bytes.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i += 1) {
    if (bytes[offset + i] !== sig[i]) return false;
  }
  return true;
}

export function inspectClientFileSignature(
  header: Uint8Array,
  expectedCategory: MediaCategory,
  ext: string
): { valid: boolean; quarantined: boolean; reason?: string } {
  if (header.length === 0) {
    return { valid: false, quarantined: false, reason: 'Empty file uploaded.' };
  }

  const headSlice = header.subarray(0, Math.min(header.length, 4096));
  const headText = new TextDecoder('utf-8', { fatal: false }).decode(headSlice);

  if (headText.includes(EICAR_TEST_SIGNATURE)) {
    return {
      valid: false,
      quarantined: true,
      reason: 'File quarantined: malware test signature detected.',
    };
  }

  if (
    (header.length >= 2 && header[0] === 0x4d && header[1] === 0x5a) ||
    (header.length >= 4 &&
      header[0] === 0x7f &&
      header[1] === 0x45 &&
      header[2] === 0x4c &&
      header[3] === 0x46) ||
    asciiAt(header, 0, 2) === '#!'
  ) {
    return {
      valid: false,
      quarantined: true,
      reason: 'File quarantined: executable binary signature is not permitted.',
    };
  }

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
  if (lowerExt === '.jpg' || lowerExt === '.jpeg') {
    const ok = header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
    return ok
      ? { valid: true, quarantined: false }
      : { valid: false, quarantined: false, reason: 'File contents do not match JPEG signature.' };
  }
  if (lowerExt === '.png') {
    const ok = bytesEqual(header, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    return ok
      ? { valid: true, quarantined: false }
      : { valid: false, quarantined: false, reason: 'File contents do not match PNG signature.' };
  }
  if (lowerExt === '.gif') {
    const ok = asciiAt(header, 0, 4) === 'GIF8';
    return ok
      ? { valid: true, quarantined: false }
      : { valid: false, quarantined: false, reason: 'File contents do not match GIF signature.' };
  }
  if (lowerExt === '.webp') {
    const ok = asciiAt(header, 0, 4) === 'RIFF' && asciiAt(header, 8, 12) === 'WEBP';
    return ok
      ? { valid: true, quarantined: false }
      : { valid: false, quarantined: false, reason: 'File contents do not match WEBP signature.' };
  }
  if (lowerExt === '.pdf') {
    const ok = asciiAt(header, 0, 5) === '%PDF-';
    return ok
      ? { valid: true, quarantined: false }
      : { valid: false, quarantined: false, reason: 'File contents do not match PDF signature.' };
  }
  if (lowerExt === '.mp4' || lowerExt === '.mov') {
    const ok = asciiAt(header, 4, 8) === 'ftyp';
    return ok
      ? { valid: true, quarantined: false }
      : {
          valid: false,
          quarantined: false,
          reason: `File contents do not match ${lowerExt.toUpperCase()} container signature.`,
        };
  }
  if (lowerExt === '.webm') {
    const ok = bytesEqual(header, 0, [0x1a, 0x45, 0xdf, 0xa3]);
    return ok
      ? { valid: true, quarantined: false }
      : { valid: false, quarantined: false, reason: 'File contents do not match WEBM container signature.' };
  }
  if (lowerExt === '.mp3') {
    const hasId3 = asciiAt(header, 0, 3) === 'ID3';
    const hasSync = header.length >= 2 && header[0] === 0xff && (header[1] & 0xe0) === 0xe0;
    return hasId3 || hasSync
      ? { valid: true, quarantined: false }
      : { valid: false, quarantined: false, reason: 'File contents do not match MP3 signature.' };
  }
  if (lowerExt === '.wav') {
    const ok = asciiAt(header, 0, 4) === 'RIFF' && asciiAt(header, 8, 12) === 'WAVE';
    return ok
      ? { valid: true, quarantined: false }
      : { valid: false, quarantined: false, reason: 'File contents do not match WAV signature.' };
  }
  if (lowerExt === '.aac') {
    const hasAdts = header.length >= 2 && header[0] === 0xff && (header[1] & 0xf0) === 0xf0;
    const hasFtyp = asciiAt(header, 4, 8) === 'ftyp';
    return hasAdts || hasFtyp
      ? { valid: true, quarantined: false }
      : { valid: false, quarantined: false, reason: 'File contents do not match AAC signature.' };
  }
  if (lowerExt === '.ogg') {
    const ok = asciiAt(header, 0, 4) === 'OggS';
    return ok
      ? { valid: true, quarantined: false }
      : { valid: false, quarantined: false, reason: 'File contents do not match OGG signature.' };
  }

  return { valid: false, quarantined: false, reason: 'Unsupported file format.' };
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

  const format = getFormatByExtension(file.name);
  if (!format) {
    throw new Error(
      'Unsupported file extension. Allowed: JPG, JPEG, PNG, WEBP, GIF, MP4, WEBM, MOV, MP3, WAV, AAC, OGG, PDF.'
    );
  }
  const normalizedMime = (file.type || '').toLowerCase().trim();
  if (
    normalizedMime &&
    !format.mimeTypes.includes(normalizedMime) &&
    normalizedMime !== 'application/octet-stream'
  ) {
    throw new Error(`MIME type "${normalizedMime}" does not match ${format.label} format.`);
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
  const sigResult = inspectClientFileSignature(headerBuf, format.category, format.ext);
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
  const resolvedMime = format.mimeTypes.includes(normalizedMime)
    ? normalizedMime
    : format.mimeTypes[0];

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
