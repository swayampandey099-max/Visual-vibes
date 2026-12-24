import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  STORAGE_ROOT,
  loadMetaState,
  type ServerMediaRecord,
  type ServerMetaState,
} from './storageStore.ts';
import { objectStorage } from './objectStorage.ts';

export const BACKUPS_DIR = path.resolve(STORAGE_ROOT, 'backups');
const MAX_SNAPSHOTS_TO_KEEP = 14;
const EXPORT_SCHEMA_VERSION = '1.0.0';

export interface BackupSnapshotSummary {
  fileName: string;
  createdAt: string;
  reason: string;
  sizeBytes: number;
  checksumSha256: string;
  objectCount: number;
}

interface BackupSnapshotFile {
  schemaVersion: string;
  createdAt: string;
  reason: string;
  driver: string;
  checksumSha256: string;
  state: ServerMetaState;
}

export interface MigrationStorageExport {
  schemaVersion: string;
  exportType: 'visual-vibes-storage-metadata';
  exportedAt: string;
  objectStorageDriver: string;
  checksumSha256: string;
  counts: {
    objects: number;
    shareLinks: number;
    privateShares: number;
    feedPosts: number;
    objectFilesOnDisk: number;
  };
  objects: ServerMediaRecord[];
  shareLinks: {
    linkId: string;
    fileId: string;
    ownerUid: string;
    allowDownload: boolean;
    isPasswordProtected: boolean;
    expiresAt: string | null;
    isRevoked: boolean;
    accessCount: number;
    createdAt: string;
  }[];
  privateShares: {
    permId: string;
    fileId: string;
    ownerUid: string;
    recipientEmail: string;
    permission: 'view' | 'download';
    isRevoked: boolean;
    createdAt: string;
  }[];
  feedPosts: {
    postId: string;
    fileId: string;
    ownerUid: string;
    allowDownload: boolean;
    createdAt: string;
  }[];
  stats: ServerMetaState['stats'];
}

function ensureBackupsDir(): void {
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
}

function resolveSafeBackupPath(fileName: string): string {
  if (!/^meta-backup-[a-zA-Z0-9_-]+\.json$/.test(fileName)) {
    throw new Error('Invalid backup filename');
  }
  const resolved = path.resolve(BACKUPS_DIR, fileName);
  if (!resolved.startsWith(BACKUPS_DIR + path.sep)) {
    throw new Error('Path traversal rejected');
  }
  return resolved;
}

function sha256Of(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function pruneOldSnapshots(): void {
  ensureBackupsDir();
  const entries = fs
    .readdirSync(BACKUPS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^meta-backup-.*\.json$/.test(entry.name))
    .map((entry) => entry.name)
    .sort()
    .reverse();

  for (const stale of entries.slice(MAX_SNAPSHOTS_TO_KEEP)) {
    try {
      fs.rmSync(resolveSafeBackupPath(stale), { force: true });
    } catch {
      // ignore cleanup error
    }
  }
}

/**
 * Writes an atomic, checksum-verified JSON snapshot of server metadata into ./storage/backups/.
 * Binary files remain in object storage and are referenced by immutable storageKey.
 */
export function createMetadataSnapshot(reason = 'manual'): BackupSnapshotSummary {
  ensureBackupsDir();
  const state = loadMetaState();
  const createdAt = new Date().toISOString();
  const safeStamp = createdAt.replace(/[:.]/g, '-');
  const fileName = `meta-backup-${safeStamp}.json`;
  const targetPath = resolveSafeBackupPath(fileName);
  const tmpPath = `${targetPath}.tmp`;

  const serializedState = JSON.stringify(state);
  const checksumSha256 = sha256Of(serializedState);

  const snapshot: BackupSnapshotFile = {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    createdAt,
    reason,
    driver: objectStorage.driverName,
    checksumSha256,
    state,
  };

  const payload = JSON.stringify(snapshot, null, 2);
  fs.writeFileSync(tmpPath, payload, 'utf8');
  fs.renameSync(tmpPath, targetPath);

  pruneOldSnapshots();

  return {
    fileName,
    createdAt,
    reason,
    sizeBytes: Buffer.byteLength(payload, 'utf8'),
    checksumSha256,
    objectCount: Object.keys(state.objects).length,
  };
}

export function listMetadataSnapshots(): BackupSnapshotSummary[] {
  ensureBackupsDir();
  const files = fs
    .readdirSync(BACKUPS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^meta-backup-.*\.json$/.test(entry.name))
    .map((entry) => entry.name)
    .sort()
    .reverse();

  const summaries: BackupSnapshotSummary[] = [];
  for (const fileName of files) {
    try {
      const fullPath = resolveSafeBackupPath(fileName);
      const stat = fs.statSync(fullPath);
      const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as Partial<BackupSnapshotFile>;
      summaries.push({
        fileName,
        createdAt: parsed.createdAt || stat.mtime.toISOString(),
        reason: parsed.reason || 'snapshot',
        sizeBytes: stat.size,
        checksumSha256: parsed.checksumSha256 || '',
        objectCount: Object.keys(parsed.state?.objects || {}).length,
      });
    } catch {
      // skip unreadable snapshot file
    }
  }
  return summaries;
}

/**
 * Produces a migration-ready, secret-free JSON export of object storage metadata.
 * Deliberately excludes share link tokens and password hashes.
 */
export function buildMigrationStorageExport(): MigrationStorageExport {
  const state = loadMetaState();
  const objects = Object.values(state.objects);
  const shareLinks = Object.values(state.shareLinks).map((link) => ({
    linkId: link.linkId,
    fileId: link.fileId,
    ownerUid: link.ownerUid,
    allowDownload: link.allowDownload,
    isPasswordProtected: Boolean(link.passwordHash),
    expiresAt: link.expiresAt || null,
    isRevoked: link.isRevoked,
    accessCount: link.accessCount,
    createdAt: link.createdAt,
  }));
  const privateShares = Object.values(state.privateShares).map((perm) => ({
    permId: perm.permId,
    fileId: perm.fileId,
    ownerUid: perm.ownerUid,
    recipientEmail: perm.recipientEmail,
    permission: perm.permission,
    isRevoked: perm.isRevoked,
    createdAt: perm.createdAt,
  }));
  const feedPosts = Object.values(state.feedPosts || {}).map((post) => ({
    postId: post.postId,
    fileId: post.fileId,
    ownerUid: post.ownerUid,
    allowDownload: post.allowDownload,
    createdAt: post.createdAt,
  }));

  const diskKeys = objectStorage.listObjectKeys();
  const bodyForChecksum = JSON.stringify({ objects, shareLinks, privateShares, feedPosts, stats: state.stats });

  return {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    exportType: 'visual-vibes-storage-metadata',
    exportedAt: new Date().toISOString(),
    objectStorageDriver: objectStorage.driverName,
    checksumSha256: sha256Of(bodyForChecksum),
    counts: {
      objects: objects.length,
      shareLinks: shareLinks.length,
      privateShares: privateShares.length,
      feedPosts: feedPosts.length,
      objectFilesOnDisk: diskKeys.length,
    },
    objects,
    shareLinks,
    privateShares,
    feedPosts,
    stats: state.stats,
  };
}

/**
 * Ensures at least one daily automated snapshot exists on startup and schedules rolling 24h backups.
 */
export function startAutomatedBackupSchedule(): void {
  try {
    const existing = listMetadataSnapshots();
    const oneDayMs = 24 * 60 * 60 * 1000;
    const latestTs = existing[0] ? new Date(existing[0].createdAt).getTime() : 0;
    if (!latestTs || Date.now() - latestTs > oneDayMs) {
      createMetadataSnapshot('scheduled-daily');
    }
  } catch (err) {
    console.error('Initial metadata backup failed:', err);
  }

  setInterval(() => {
    try {
      createMetadataSnapshot('scheduled-daily');
    } catch (err) {
      console.error('Scheduled metadata backup failed:', err);
    }
  }, 24 * 60 * 60 * 1000).unref();
}
