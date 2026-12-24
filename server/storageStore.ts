import fs from 'node:fs';
import path from 'node:path';
import type { MediaCategory } from '../src/shared/mediaConfig.ts';

export const STORAGE_ROOT = path.resolve(process.cwd(), 'storage');
export const OBJECTS_DIR = path.resolve(STORAGE_ROOT, 'objects');
export const CHUNKS_DIR = path.resolve(STORAGE_ROOT, 'chunks');
export const META_FILE = path.resolve(STORAGE_ROOT, 'meta.json');

export interface ServerMediaRecord {
  fileId: string;
  storageKey: string;
  ownerUid: string;
  ownerEmail: string;
  fileName: string;
  originalName: string;
  mimeType: string;
  extension: string;
  mediaType: MediaCategory;
  sizeBytes: number;
  sha256: string;
  scanStatus: 'clean' | 'quarantined';
  quarantineReason?: string;
  createdAt: string;
}

export interface ServerShareLink {
  linkId: string;
  token: string;
  fileId: string;
  ownerUid: string;
  passwordHash?: string;
  allowDownload: boolean;
  expiresAt?: string;
  isRevoked: boolean;
  accessCount: number;
  createdAt: string;
}

export interface ServerPrivateShare {
  permId: string;
  fileId: string;
  ownerUid: string;
  recipientEmail: string;
  permission: 'view' | 'download';
  isRevoked: boolean;
  createdAt: string;
}

export interface ServerSecurityEvent {
  id: string;
  timestamp: string;
  type: 'upload_rejected' | 'quarantine' | 'share_denied' | 'rate_limited' | 'share_accessed' | 'admin_action';
  summary: string;
  actor?: string;
}

export interface ServerFeedPost {
  postId: string;
  fileId: string;
  ownerUid: string;
  allowDownload: boolean;
  createdAt: string;
}

export interface ServerMetaState {
  objects: Record<string, ServerMediaRecord>;
  shareLinks: Record<string, ServerShareLink>;
  privateShares: Record<string, ServerPrivateShare>;
  feedPosts: Record<string, ServerFeedPost>;
  securityEvents: ServerSecurityEvent[];
  stats: {
    uploadsRejected: number;
    quarantinedCount: number;
    rateLimitHits: number;
  };
}

const EMPTY_STATE: ServerMetaState = {
  objects: {},
  shareLinks: {},
  privateShares: {},
  feedPosts: {},
  securityEvents: [],
  stats: {
    uploadsRejected: 0,
    quarantinedCount: 0,
    rateLimitHits: 0,
  },
};

export function ensureStorageDirs(): void {
  fs.mkdirSync(OBJECTS_DIR, { recursive: true });
  fs.mkdirSync(CHUNKS_DIR, { recursive: true });
}

export function resolveSafeObjectPath(storageKey: string): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(storageKey)) {
    throw new Error('Invalid storage key');
  }
  const resolved = path.resolve(OBJECTS_DIR, storageKey);
  if (!resolved.startsWith(OBJECTS_DIR + path.sep)) {
    throw new Error('Path traversal rejected');
  }
  return resolved;
}

export function resolveSafeChunkDir(uploadId: string): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(uploadId)) {
    throw new Error('Invalid upload identifier');
  }
  const resolved = path.resolve(CHUNKS_DIR, uploadId);
  if (!resolved.startsWith(CHUNKS_DIR + path.sep)) {
    throw new Error('Path traversal rejected');
  }
  return resolved;
}

let cachedState: ServerMetaState | null = null;

export function loadMetaState(): ServerMetaState {
  ensureStorageDirs();
  if (cachedState) return cachedState;
  try {
    if (fs.existsSync(META_FILE)) {
      const raw = fs.readFileSync(META_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<ServerMetaState>;
      cachedState = {
        objects: parsed.objects ?? {},
        shareLinks: parsed.shareLinks ?? {},
        privateShares: parsed.privateShares ?? {},
        feedPosts: parsed.feedPosts ?? {},
        securityEvents: Array.isArray(parsed.securityEvents) ? parsed.securityEvents : [],
        stats: {
          uploadsRejected: parsed.stats?.uploadsRejected ?? 0,
          quarantinedCount: parsed.stats?.quarantinedCount ?? 0,
          rateLimitHits: parsed.stats?.rateLimitHits ?? 0,
        },
      };
      return cachedState;
    }
  } catch (err) {
    console.error('Failed to load server metadata state:', err);
  }
  cachedState = structuredClone(EMPTY_STATE);
  return cachedState;
}

export function saveMetaState(state: ServerMetaState): void {
  ensureStorageDirs();
  cachedState = state;
  const tmpFile = `${META_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpFile, META_FILE);
}

export function recordSecurityEvent(
  state: ServerMetaState,
  event: Omit<ServerSecurityEvent, 'id' | 'timestamp'>
): void {
  state.securityEvents.unshift({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp: new Date().toISOString(),
    ...event,
  });
  if (state.securityEvents.length > 200) {
    state.securityEvents.length = 200;
  }
}
