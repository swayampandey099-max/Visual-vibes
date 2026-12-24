import {
  adminListAllMedia,
  adminListAuditLogs,
  adminListReports,
  adminListUsers,
  getPlatformSettings,
  listFeedPosts,
  listFolders,
  listMyOutgoingShares,
  listMySharedLinks,
  listPublicProfiles,
  listUploadJobs,
  listUserMediaFiles,
} from '../../lib/firestoreService';
import type { UserProfile } from '../../types/models';

const EXPORT_SCHEMA_VERSION = '1.0.0';

/**
 * Recursively converts Firestore Timestamp instances (or Date values) to portable
 * ISO-8601 strings so backups can be migrated to PostgreSQL, MongoDB, or any other DB.
 */
function serializePortable(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'object') {
    const maybeTs = value as { toDate?: () => Date };
    if (typeof maybeTs.toDate === 'function') {
      try {
        return maybeTs.toDate().toISOString();
      } catch {
        return null;
      }
    }
    if (value instanceof Date) {
      return value.toISOString();
    }
    if (Array.isArray(value)) {
      return value.map(serializePortable);
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = serializePortable(v);
    }
    return out;
  }
  return value;
}

async function computeSha256Hex(text: string): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    return '';
  }
  const encoded = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export interface MigrationDatabaseBundle {
  schemaVersion: string;
  exportType: 'visual-vibes-database-admin' | 'visual-vibes-database-user';
  exportedAt: string;
  sourceDatabase: 'firestore';
  mediaStorageNote: string;
  checksumSha256: string;
  counts: Record<string, number>;
  collections: Record<string, unknown>;
}

/**
 * Builds a portable, migration-ready JSON export of platform database records (admin only).
 * Actual binary media files remain in object storage and are referenced by immutable storageKey.
 */
export async function buildAdminDatabaseExport(): Promise<MigrationDatabaseBundle> {
  const [users, publicProfiles, mediaFiles, reports, auditLogs, platformSettings, feedPosts] =
    await Promise.all([
      adminListUsers(),
      listPublicProfiles(100),
      adminListAllMedia(),
      adminListReports(),
      adminListAuditLogs(),
      getPlatformSettings(),
      listFeedPosts(),
    ]);

  const collections = serializePortable({
    users,
    publicProfiles,
    mediaFiles,
    reports,
    auditLogs,
    platformSettings: [platformSettings],
    feedPosts,
  }) as Record<string, unknown>;

  const checksumSha256 = await computeSha256Hex(JSON.stringify(collections));

  return {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    exportType: 'visual-vibes-database-admin',
    exportedAt: new Date().toISOString(),
    sourceDatabase: 'firestore',
    mediaStorageNote:
      'Binary media files are stored separately in object storage and linked by immutable fileId and storageKey.',
    checksumSha256,
    counts: {
      users: users.length,
      publicProfiles: publicProfiles.length,
      mediaFiles: mediaFiles.length,
      reports: reports.length,
      auditLogs: auditLogs.length,
      feedPosts: feedPosts.length,
    },
    collections,
  };
}

/**
 * Builds a portable, migration-ready JSON export of the signed-in user's own metadata records.
 */
export async function buildUserDatabaseExport(
  profile: UserProfile
): Promise<MigrationDatabaseBundle> {
  const [folders, mediaFiles, sharedLinks, outgoingShares, uploadJobs] = await Promise.all([
    listFolders(profile.uid),
    listUserMediaFiles(profile.uid),
    listMySharedLinks(profile.uid),
    listMyOutgoingShares(profile.uid),
    listUploadJobs(profile.uid),
  ]);

  const collections = serializePortable({
    profile: [profile],
    folders,
    mediaFiles,
    sharedLinks: sharedLinks.map(({ token: _redacted, ...rest }) => rest),
    outgoingShares,
    uploadJobs,
  }) as Record<string, unknown>;

  const checksumSha256 = await computeSha256Hex(JSON.stringify(collections));

  return {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    exportType: 'visual-vibes-database-user',
    exportedAt: new Date().toISOString(),
    sourceDatabase: 'firestore',
    mediaStorageNote:
      'Binary media files are stored separately in object storage and linked by immutable fileId and storageKey.',
    checksumSha256,
    counts: {
      folders: folders.length,
      mediaFiles: mediaFiles.length,
      sharedLinks: sharedLinks.length,
      outgoingShares: outgoingShares.length,
      uploadJobs: uploadJobs.length,
    },
    collections,
  };
}

export function triggerJsonDownload(bundle: unknown, fileName: string): void {
  const blob = new Blob([JSON.stringify(bundle, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
