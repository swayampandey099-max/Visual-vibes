import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User as FirebaseAuthUser } from 'firebase/auth';
import {
  isAdminEmail,
  DEFAULT_MAX_FILE_SIZE_BYTES,
  DEFAULT_USER_QUOTA_BYTES,
  type MediaCategory,
} from '../shared/mediaConfig';
import { createStableId, isValidStableId } from '../shared/ids';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  AuditLogItem,
  CollectionItem,
  DirectConversationItem,
  DirectMessageItem,
  FeedCommentItem,
  FeedPostItem,
  FolderItem,
  MediaFileItem,
  NotificationItem,
  NotificationPrefs,
  PlatformSettingItem,
  PublicProfileItem,
  ReportItem,
  SharedLinkItem,
  SharingPermissionItem,
  ThemePreference,
  UploadJobItem,
  UploadStatus,
  UserProfile,
  UserRole,
  UserSessionItem,
  UserStatus,
} from '../types/models';

export function makeSafeId(prefix = 'id'): string {
  return createStableId(prefix);
}

export function detectBrowserInfo(): { deviceLabel: string; browser: string; os: string } {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  let browser = 'Web Browser';
  if (ua.includes('Edg/')) browser = 'Microsoft Edge';
  else if (ua.includes('Chrome/')) browser = 'Google Chrome';
  else if (ua.includes('Firefox/')) browser = 'Mozilla Firefox';
  else if (ua.includes('Safari/') && !ua.includes('Chrome')) browser = 'Safari';

  let os = 'Desktop OS';
  if (ua.includes('Mac OS X')) os = 'macOS';
  else if (ua.includes('Windows')) os = 'Windows';
  else if (ua.includes('Android')) os = 'Android';
  else if (ua.includes('iPhone') || ua.includes('iPad')) os = 'iOS';
  else if (ua.includes('Linux')) os = 'Linux';

  return { deviceLabel: `${browser} on ${os}`, browser, os };
}

export async function ensureUserProfile(authUser: FirebaseAuthUser): Promise<UserProfile> {
  const path = `users/${authUser.uid}`;
  try {
    const userRef = doc(db, 'users', authUser.uid);
    const snap = await getDoc(userRef);
    const isBootstrapAdmin =
      Boolean(authUser.emailVerified) && isAdminEmail(authUser.email);

    if (!snap.exists()) {
      const displayName = (authUser.displayName || authUser.email?.split('@')[0] || 'Creator').slice(0, 100);
      const handle = displayName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '')
        .slice(0, 40) || 'creator';
      const defaultPrefs: NotificationPrefs = {
        uploads: true,
        shares: true,
        storageAlerts: true,
        securityAlerts: true,
      };
      const newDoc = {
        uid: authUser.uid,
        email: (authUser.email || '').toLowerCase(),
        displayName,
        handle,
        photoURL: (authUser.photoURL || '').slice(0, 500),
        role: (isBootstrapAdmin ? 'admin' : 'user') as UserRole,
        status: 'active' as UserStatus,
        storageQuotaBytes: isBootstrapAdmin ? Number.MAX_SAFE_INTEGER : DEFAULT_USER_QUOTA_BYTES,
        storageUsedBytes: 0,
        theme: 'light' as ThemePreference,
        twoFactorEnabled: false,
        notificationPrefs: defaultPrefs,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
      };
      await setDoc(userRef, newDoc);

      await setDoc(doc(db, 'publicProfiles', authUser.uid), {
        uid: authUser.uid,
        displayName,
        handle,
        photoURL: (authUser.photoURL || '').slice(0, 500),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await createAuditLog({
        actorId: authUser.uid,
        actorEmail: (authUser.email || '').toLowerCase(),
        action: 'account.created',
        resourceType: 'user',
        resourceId: authUser.uid,
        summary: 'User account initialized via verified Google sign-in',
        severity: 'info',
      });

      const createdSnap = await getDoc(userRef);
      return createdSnap.data() as UserProfile;
    }

    const existingProfile = { ...(snap.data() as UserProfile), uid: authUser.uid };
    if (isBootstrapAdmin && (existingProfile.role !== 'admin' || existingProfile.storageQuotaBytes < Number.MAX_SAFE_INTEGER)) {
      await updateDoc(userRef, {
        role: 'admin',
        storageQuotaBytes: Number.MAX_SAFE_INTEGER,
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      existingProfile.role = 'admin';
      existingProfile.storageQuotaBytes = Number.MAX_SAFE_INTEGER;
    } else {
      await updateDoc(userRef, {
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    const pubRef = doc(db, 'publicProfiles', authUser.uid);
    const pubSnap = await getDoc(pubRef).catch(() => null);
    if (pubSnap && !pubSnap.exists()) {
      await setDoc(pubRef, {
        uid: authUser.uid,
        displayName: (existingProfile.displayName || 'Creator').slice(0, 100),
        ...(existingProfile.handle ? { handle: existingProfile.handle.slice(0, 60) } : {}),
        ...(existingProfile.photoURL ? { photoURL: existingProfile.photoURL.slice(0, 500) } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
    return existingProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function recordUserSession(uid: string): Promise<string> {
  const sessionId = makeSafeId('sess');
  const path = `userSessions/${sessionId}`;
  const info = detectBrowserInfo();
  try {
    await setDoc(doc(db, 'userSessions', sessionId), {
      ownerId: uid,
      deviceLabel: info.deviceLabel,
      browser: info.browser,
      os: info.os,
      isRevoked: false,
      createdAt: serverTimestamp(),
      lastActiveAt: serverTimestamp(),
    });
    return sessionId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listUserSessions(uid: string): Promise<UserSessionItem[]> {
  try {
    const q = query(collection(db, 'userSessions'), where('ownerId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<UserSessionItem, 'id'>) }))
      .sort((a, b) => (b.lastActiveAt?.toMillis() ?? 0) - (a.lastActiveAt?.toMillis() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'userSessions');
  }
}

export async function revokeUserSession(sessionId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'userSessions', sessionId), {
      isRevoked: true,
      lastActiveAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `userSessions/${sessionId}`);
  }
}

export async function updateUserProfile(
  uid: string,
  updates: Partial<Pick<UserProfile, 'displayName' | 'handle' | 'photoURL' | 'theme' | 'twoFactorEnabled' | 'notificationPrefs'>>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
    if (updates.displayName !== undefined || updates.handle !== undefined || updates.photoURL !== undefined) {
      await updateDoc(doc(db, 'publicProfiles', uid), {
        ...(updates.displayName !== undefined ? { displayName: updates.displayName.slice(0, 100) } : {}),
        ...(updates.handle !== undefined ? { handle: updates.handle.slice(0, 60) } : {}),
        ...(updates.photoURL !== undefined ? { photoURL: updates.photoURL.slice(0, 500) } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function adjustUserStorageUsed(uid: string, newUsedBytes: number): Promise<void> {
  const safeVal = Math.max(0, Math.round(newUsedBytes));
  try {
    await updateDoc(doc(db, 'users', uid), {
      storageUsedBytes: safeVal,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

// ---------------------------------------------------------------------------
// Folders & Collections
// ---------------------------------------------------------------------------
export async function listFolders(uid: string): Promise<FolderItem[]> {
  try {
    const q = query(collection(db, 'folders'), where('ownerId', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<FolderItem, 'id'>) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'folders');
  }
}

export async function createFolder(
  uid: string,
  name: string,
  parentId?: string,
  color = '#0891B2'
): Promise<string> {
  const folderId = makeSafeId('fld');
  const cleanName = name.trim().slice(0, 120);
  try {
    await setDoc(doc(db, 'folders', folderId), {
      ownerId: uid,
      name: cleanName,
      ...(parentId ? { parentId } : {}),
      color: color.slice(0, 24),
      isTrashed: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return folderId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `folders/${folderId}`);
  }
}

export async function renameFolder(folderId: string, name: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'folders', folderId), {
      name: name.trim().slice(0, 120),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `folders/${folderId}`);
  }
}

export async function deleteFolderDoc(folderId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'folders', folderId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `folders/${folderId}`);
  }
}

export async function listCollections(uid: string): Promise<CollectionItem[]> {
  try {
    const q = query(collection(db, 'collections'), where('ownerId', '==', uid), limit(60));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CollectionItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'collections');
  }
}

export async function createCollection(
  uid: string,
  name: string,
  description = ''
): Promise<string> {
  const colId = makeSafeId('col');
  try {
    await setDoc(doc(db, 'collections', colId), {
      ownerId: uid,
      name: name.trim().slice(0, 120),
      description: description.trim().slice(0, 400),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return colId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `collections/${colId}`);
  }
}

// ---------------------------------------------------------------------------
// Media Files
// ---------------------------------------------------------------------------
export async function listUserMediaFiles(uid: string): Promise<MediaFileItem[]> {
  try {
    const q = query(collection(db, 'mediaFiles'), where('ownerId', '==', uid), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<MediaFileItem, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'mediaFiles');
  }
}

export async function saveUploadedMediaFile(input: {
  fileId: string;
  ownerId: string;
  name: string;
  originalName: string;
  mimeType: string;
  extension: string;
  mediaType: MediaCategory;
  sizeBytes: number;
  sha256: string;
  storageKey: string;
  folderId?: string;
}): Promise<void> {
  if (!isValidStableId(input.fileId) || !isValidStableId(input.storageKey)) {
    throw new Error('Media records require stable file and object storage identifiers.');
  }
  if (input.storageKey.startsWith('data:') || input.storageKey.startsWith('blob:')) {
    throw new Error('Binary media must be stored in object storage, not inside database documents.');
  }
  try {
    await setDoc(doc(db, 'mediaFiles', input.fileId), {
      ownerId: input.ownerId,
      name: input.name.slice(0, 200),
      originalName: input.originalName.slice(0, 200),
      mimeType: input.mimeType.slice(0, 100),
      extension: input.extension.slice(0, 16),
      mediaType: input.mediaType,
      sizeBytes: input.sizeBytes,
      sha256: input.sha256.slice(0, 128),
      storageKey: input.storageKey,
      ...(input.folderId ? { folderId: input.folderId } : {}),
      status: 'ready',
      scanStatus: 'clean',
      isFavourite: false,
      isTrashed: false,
      isPublicShared: false,
      tags: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastAccessedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `mediaFiles/${input.fileId}`);
  }
}

export async function updateMediaFile(
  fileId: string,
  updates: Partial<Pick<MediaFileItem, 'name' | 'folderId' | 'collectionId' | 'isFavourite' | 'isTrashed' | 'isPublicShared' | 'description' | 'tags' | 'status' | 'scanStatus'>>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'mediaFiles', fileId), {
      ...updates,
      ...(updates.name ? { name: updates.name.trim().slice(0, 200) } : {}),
      ...(updates.tags ? { tags: updates.tags.slice(0, 10).map((t) => t.slice(0, 32)) } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `mediaFiles/${fileId}`);
  }
}

export async function touchMediaFileAccess(fileId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'mediaFiles', fileId), {
      lastAccessedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `mediaFiles/${fileId}`);
  }
}

export async function deleteMediaFileDoc(fileId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'mediaFiles', fileId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `mediaFiles/${fileId}`);
  }
}

// ---------------------------------------------------------------------------
// Sharing (Public Links & Private Shares)
// ---------------------------------------------------------------------------
export async function listMySharedLinks(uid: string): Promise<SharedLinkItem[]> {
  try {
    const q = query(collection(db, 'sharedLinks'), where('ownerId', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<SharedLinkItem, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'sharedLinks');
  }
}

export async function saveSharedLink(input: {
  linkId: string;
  ownerId: string;
  fileId: string;
  fileName: string;
  mediaType: MediaCategory;
  token: string;
  isPasswordProtected: boolean;
  allowDownload: boolean;
  expiresAt?: string;
}): Promise<void> {
  try {
    await setDoc(doc(db, 'sharedLinks', input.linkId), {
      ownerId: input.ownerId,
      fileId: input.fileId,
      fileName: input.fileName.slice(0, 200),
      mediaType: input.mediaType,
      token: input.token,
      isPasswordProtected: input.isPasswordProtected,
      allowDownload: input.allowDownload,
      ...(input.expiresAt ? { expiresAt: input.expiresAt.slice(0, 64) } : {}),
      isRevoked: false,
      accessCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `sharedLinks/${input.linkId}`);
  }
}

export async function updateSharedLinkDoc(
  linkId: string,
  updates: Partial<Pick<SharedLinkItem, 'isPasswordProtected' | 'allowDownload' | 'expiresAt' | 'isRevoked'>>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'sharedLinks', linkId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `sharedLinks/${linkId}`);
  }
}

export async function listMyOutgoingShares(uid: string): Promise<SharingPermissionItem[]> {
  try {
    const q = query(collection(db, 'sharingPermissions'), where('ownerId', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<SharingPermissionItem, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'sharingPermissions');
  }
}

export async function listSharedWithMe(email: string): Promise<SharingPermissionItem[]> {
  try {
    const q = query(
      collection(db, 'sharingPermissions'),
      where('recipientEmail', '==', email.toLowerCase().trim()),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<SharingPermissionItem, 'id'>) }))
      .filter((p) => !p.isRevoked)
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'sharingPermissions');
  }
}

export async function savePrivateShareDoc(input: {
  permId: string;
  ownerId: string;
  ownerEmail: string;
  fileId: string;
  fileName: string;
  mediaType: MediaCategory;
  sizeBytes: number;
  recipientEmail: string;
  permission: 'view' | 'download';
}): Promise<void> {
  try {
    await setDoc(doc(db, 'sharingPermissions', input.permId), {
      ownerId: input.ownerId,
      ownerEmail: input.ownerEmail.toLowerCase(),
      fileId: input.fileId,
      fileName: input.fileName.slice(0, 200),
      mediaType: input.mediaType,
      sizeBytes: input.sizeBytes,
      recipientEmail: input.recipientEmail.toLowerCase().trim(),
      permission: input.permission,
      isRevoked: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `sharingPermissions/${input.permId}`);
  }
}

export async function revokePrivateShareDoc(permId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'sharingPermissions', permId), {
      isRevoked: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `sharingPermissions/${permId}`);
  }
}

// ---------------------------------------------------------------------------
// Upload Jobs & Notifications
// ---------------------------------------------------------------------------
export async function listUploadJobs(uid: string): Promise<UploadJobItem[]> {
  try {
    const q = query(collection(db, 'uploadJobs'), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<UploadJobItem, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'uploadJobs');
  }
}

export async function recordUploadJob(input: {
  ownerId: string;
  fileId?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  bytesUploaded: number;
  status: UploadStatus;
  errorMessage?: string;
}): Promise<string> {
  const jobId = makeSafeId('job');
  try {
    await setDoc(doc(db, 'uploadJobs', jobId), {
      ownerId: input.ownerId,
      ...(input.fileId ? { fileId: input.fileId } : {}),
      fileName: input.fileName.slice(0, 200),
      mimeType: (input.mimeType || 'application/octet-stream').slice(0, 100),
      sizeBytes: input.sizeBytes,
      bytesUploaded: input.bytesUploaded,
      status: input.status,
      ...(input.errorMessage ? { errorMessage: input.errorMessage.slice(0, 400) } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return jobId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `uploadJobs/${jobId}`);
  }
}

export async function listNotifications(uid: string): Promise<NotificationItem[]> {
  try {
    const q = query(collection(db, 'notifications'), where('ownerId', '==', uid), limit(40));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationItem, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'notifications');
  }
}

export async function createNotification(input: {
  ownerId: string;
  type: NotificationItem['type'];
  title: string;
  message: string;
  relatedFileId?: string;
}): Promise<void> {
  const notifId = makeSafeId('ntf');
  try {
    await setDoc(doc(db, 'notifications', notifId), {
      ownerId: input.ownerId,
      type: input.type,
      title: input.title.slice(0, 140),
      message: input.message.slice(0, 400),
      isRead: false,
      ...(input.relatedFileId ? { relatedFileId: input.relatedFileId } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `notifications/${notifId}`);
  }
}

export async function markNotificationRead(notifId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notifId), {
      isRead: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${notifId}`);
  }
}

// ---------------------------------------------------------------------------
// Reports & Audit Logs
// ---------------------------------------------------------------------------
export async function createReport(input: {
  reporterId: string;
  reporterEmail: string;
  targetType: ReportItem['targetType'];
  targetId: string;
  targetName: string;
  reason: string;
  details?: string;
}): Promise<void> {
  const reportId = makeSafeId('rpt');
  try {
    await setDoc(doc(db, 'reports', reportId), {
      reporterId: input.reporterId,
      reporterEmail: input.reporterEmail.toLowerCase(),
      targetType: input.targetType,
      targetId: input.targetId.slice(0, 128),
      targetName: input.targetName.slice(0, 200),
      reason: input.reason.slice(0, 120),
      ...(input.details ? { details: input.details.slice(0, 800) } : {}),
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `reports/${reportId}`);
  }
}

export async function createAuditLog(input: {
  actorId: string;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  summary: string;
  severity: AuditLogItem['severity'];
}): Promise<void> {
  const logId = makeSafeId('log');
  try {
    await setDoc(doc(db, 'auditLogs', logId), {
      actorId: input.actorId,
      actorEmail: input.actorEmail.toLowerCase(),
      action: input.action.slice(0, 80),
      resourceType: input.resourceType.slice(0, 60),
      ...(input.resourceId ? { resourceId: input.resourceId.slice(0, 128) } : {}),
      summary: input.summary.slice(0, 300),
      severity: input.severity,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `auditLogs/${logId}`);
  }
}

export async function listMyAuditLogs(uid: string): Promise<AuditLogItem[]> {
  try {
    const q = query(collection(db, 'auditLogs'), where('actorId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogItem, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'auditLogs');
  }
}

// ---------------------------------------------------------------------------
// Admin Queries & Mutations (Protected by Firestore rules isAdmin())
// ---------------------------------------------------------------------------
export async function adminListUsers(): Promise<UserProfile[]> {
  try {
    const q = query(collection(db, 'users'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as UserProfile), uid: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export async function adminUpdateUser(
  uid: string,
  updates: Partial<Pick<UserProfile, 'status' | 'role' | 'storageQuotaBytes' | 'canPost'>>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function adminListAllMedia(): Promise<MediaFileItem[]> {
  try {
    const q = query(collection(db, 'mediaFiles'), limit(150));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MediaFileItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'mediaFiles');
  }
}

export async function adminListReports(): Promise<ReportItem[]> {
  try {
    const q = query(collection(db, 'reports'), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<ReportItem, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'reports');
  }
}

export async function adminResolveReport(
  reportId: string,
  status: ReportItem['status'],
  resolutionNote: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'reports', reportId), {
      status,
      resolutionNote: resolutionNote.slice(0, 400),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `reports/${reportId}`);
  }
}

export async function adminListAuditLogs(): Promise<AuditLogItem[]> {
  try {
    const q = query(collection(db, 'auditLogs'), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogItem, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'auditLogs');
  }
}

export async function getPlatformSettings(): Promise<PlatformSettingItem> {
  try {
    const snap = await getDoc(doc(db, 'platformSettings', 'global'));
    if (snap.exists()) return snap.data() as PlatformSettingItem;
  } catch {
    // default fallback if not yet created by admin
  }
  return {
    defaultQuotaBytes: DEFAULT_USER_QUOTA_BYTES,
    maxFileSizeBytes: DEFAULT_MAX_FILE_SIZE_BYTES,
    allowPublicLinks: true,
    requireScanBeforeShare: true,
    maintenanceMode: false,
    updatedBy: 'forgiveme0999@gmail.com',
  };
}

export async function adminSavePlatformSettings(
  adminEmail: string,
  settings: Omit<PlatformSettingItem, 'updatedAt' | 'updatedBy'>
): Promise<void> {
  try {
    await setDoc(doc(db, 'platformSettings', 'global'), {
      ...settings,
      updatedAt: serverTimestamp(),
      updatedBy: adminEmail.toLowerCase(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'platformSettings/global');
  }
}

// ---------------------------------------------------------------------------
// Engaging Social Feed (Protected View-Only Posts, Likes, Comments, Saves)
// ---------------------------------------------------------------------------
export async function listFeedPosts(): Promise<FeedPostItem[]> {
  try {
    const q = query(collection(db, 'feedPosts'), limit(80));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<FeedPostItem, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'feedPosts');
  }
}

export async function createFeedPost(input: {
  postId: string;
  ownerId: string;
  ownerDisplayName: string;
  ownerHandle?: string;
  ownerPhotoURL?: string;
  fileId: string;
  fileName: string;
  mediaType: MediaCategory;
  mimeType: string;
  sizeBytes: number;
  caption: string;
  tags?: string[];
}): Promise<void> {
  const cleanTags = (input.tags || [])
    .map((t) => t.trim().replace(/^#/, '').slice(0, 32))
    .filter(Boolean)
    .slice(0, 10);
  try {
    await setDoc(doc(db, 'feedPosts', input.postId), {
      ownerId: input.ownerId,
      ownerDisplayName: input.ownerDisplayName.slice(0, 100),
      ...(input.ownerHandle ? { ownerHandle: input.ownerHandle.slice(0, 60) } : {}),
      ...(input.ownerPhotoURL ? { ownerPhotoURL: input.ownerPhotoURL.slice(0, 500) } : {}),
      fileId: input.fileId,
      fileName: input.fileName.slice(0, 200),
      mediaType: input.mediaType,
      mimeType: input.mimeType.slice(0, 100),
      sizeBytes: input.sizeBytes,
      caption: input.caption.trim().slice(0, 800),
      tags: cleanTags,
      allowDownload: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `feedPosts/${input.postId}`);
  }
}

export async function deleteFeedPostDoc(postId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'feedPosts', postId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `feedPosts/${postId}`);
  }
}

export async function getPostLikeState(
  postId: string,
  userId: string
): Promise<{ count: number; liked: boolean }> {
  try {
    const snap = await getDocs(query(collection(db, 'feedPosts', postId, 'likes'), limit(500)));
    const liked = snap.docs.some((d) => d.id === userId);
    return { count: snap.size, liked };
  } catch {
    return { count: 0, liked: false };
  }
}

export async function togglePostLike(
  postId: string,
  userId: string,
  currentlyLiked: boolean
): Promise<void> {
  const ref = doc(db, 'feedPosts', postId, 'likes', userId);
  try {
    if (currentlyLiked) {
      await deleteDoc(ref);
    } else {
      await setDoc(ref, {
        userId,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      currentlyLiked ? OperationType.DELETE : OperationType.CREATE,
      `feedPosts/${postId}/likes/${userId}`
    );
  }
}

export async function getPostSavedState(postId: string, userId: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'feedPosts', postId, 'saves', userId));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function togglePostSave(
  postId: string,
  userId: string,
  currentlySaved: boolean
): Promise<void> {
  const ref = doc(db, 'feedPosts', postId, 'saves', userId);
  try {
    if (currentlySaved) {
      await deleteDoc(ref);
    } else {
      await setDoc(ref, {
        userId,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      currentlySaved ? OperationType.DELETE : OperationType.CREATE,
      `feedPosts/${postId}/saves/${userId}`
    );
  }
}

export async function listPostComments(postId: string): Promise<FeedCommentItem[]> {
  try {
    const q = query(collection(db, 'feedPosts', postId, 'comments'), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<FeedCommentItem, 'id'>) }))
      .sort((a, b) => (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `feedPosts/${postId}/comments`);
  }
}

export async function addPostComment(input: {
  postId: string;
  authorId: string;
  authorDisplayName: string;
  authorHandle?: string;
  body: string;
}): Promise<FeedCommentItem> {
  const commentId = makeSafeId('cmt');
  const cleanBody = input.body.trim().slice(0, 500);
  try {
    await setDoc(doc(db, 'feedPosts', input.postId, 'comments', commentId), {
      authorId: input.authorId,
      authorDisplayName: input.authorDisplayName.slice(0, 100),
      ...(input.authorHandle ? { authorHandle: input.authorHandle.slice(0, 60) } : {}),
      body: cleanBody,
      createdAt: serverTimestamp(),
    });
    return {
      id: commentId,
      authorId: input.authorId,
      authorDisplayName: input.authorDisplayName.slice(0, 100),
      authorHandle: input.authorHandle?.slice(0, 60),
      body: cleanBody,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `feedPosts/${input.postId}/comments/${commentId}`);
  }
}

export async function deletePostComment(postId: string, commentId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'feedPosts', postId, 'comments', commentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `feedPosts/${postId}/comments/${commentId}`);
  }
}

// ---------------------------------------------------------------------------
// People Discovery & Real-Time Direct Messages (DMs)
// ---------------------------------------------------------------------------
export function getDirectConversationId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('__');
}

export async function listPublicProfiles(maxCount = 60): Promise<PublicProfileItem[]> {
  try {
    const q = query(collection(db, 'publicProfiles'), limit(maxCount));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ ...(d.data() as PublicProfileItem), uid: d.id }))
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'publicProfiles');
  }
}

export function subscribeConversations(
  currentUid: string,
  onData: (conversations: DirectConversationItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'conversations'),
    where('participantIds', 'array-contains', currentUid),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<DirectConversationItem, 'id'>) }))
        .sort(
          (a, b) =>
            (b.lastMessageAt?.toMillis() ?? b.updatedAt?.toMillis() ?? 0) -
            (a.lastMessageAt?.toMillis() ?? a.updatedAt?.toMillis() ?? 0)
        );
      onData(items);
    },
    (err) => {
      console.error('Conversations listener error:', err);
      onError?.(err);
    }
  );
}

export function subscribeConversationMessages(
  conversationId: string,
  onData: (messages: DirectMessageItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'conversations', conversationId, 'messages'),
    orderBy('createdAt', 'asc'),
    limit(150)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<DirectMessageItem, 'id'>),
      }));
      onData(items);
    },
    (err) => {
      console.error('Messages listener error:', err);
      onError?.(err);
    }
  );
}

export async function sendDirectMessage(input: {
  sender: UserProfile;
  recipient: PublicProfileItem;
  body: string;
  existingConversation?: DirectConversationItem | null;
}): Promise<string> {
  const cleanBody = input.body.trim().slice(0, 2000);
  if (!cleanBody) {
    throw new Error('Message cannot be empty.');
  }
  const convId = getDirectConversationId(input.sender.uid, input.recipient.uid);
  const messageId = makeSafeId('msg');
  const convRef = doc(db, 'conversations', convId);
  const msgRef = doc(db, 'conversations', convId, 'messages', messageId);
  const preview = cleanBody.slice(0, 500);
  const [userAId, userBId] = [input.sender.uid, input.recipient.uid].sort();
  const senderIsA = input.sender.uid === userAId;

  try {
    const batch = writeBatch(db);
    if (!input.existingConversation) {
      const userADisplayName = (senderIsA ? input.sender.displayName : input.recipient.displayName || 'Creator').slice(0, 100);
      const userBDisplayName = (senderIsA ? input.recipient.displayName : input.sender.displayName || 'Creator').slice(0, 100);
      const userAHandle = (senderIsA ? input.sender.handle : input.recipient.handle)?.slice(0, 60);
      const userBHandle = (senderIsA ? input.recipient.handle : input.sender.handle)?.slice(0, 60);
      const userAPhotoURL = (senderIsA ? input.sender.photoURL : input.recipient.photoURL)?.slice(0, 500);
      const userBPhotoURL = (senderIsA ? input.recipient.photoURL : input.sender.photoURL)?.slice(0, 500);

      batch.set(convRef, {
        participantIds: [userAId, userBId],
        userAId,
        userADisplayName,
        ...(userAHandle ? { userAHandle } : {}),
        ...(userAPhotoURL ? { userAPhotoURL } : {}),
        userAUnreadCount: senderIsA ? 0 : 1,
        userBId,
        userBDisplayName,
        ...(userBHandle ? { userBHandle } : {}),
        ...(userBPhotoURL ? { userBPhotoURL } : {}),
        userBUnreadCount: senderIsA ? 1 : 0,
        lastMessageText: preview,
        lastMessageSenderId: input.sender.uid,
        lastMessageAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const nextUnreadA = senderIsA
        ? 0
        : Math.min(100000, (input.existingConversation.userAUnreadCount || 0) + 1);
      const nextUnreadB = senderIsA
        ? Math.min(100000, (input.existingConversation.userBUnreadCount || 0) + 1)
        : 0;
      const updates: Record<string, unknown> = {
        userAUnreadCount: nextUnreadA,
        userBUnreadCount: nextUnreadB,
        lastMessageText: preview,
        lastMessageSenderId: input.sender.uid,
        lastMessageAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (senderIsA) {
        updates.userADisplayName = (input.sender.displayName || 'Creator').slice(0, 100);
        if (input.sender.handle) updates.userAHandle = input.sender.handle.slice(0, 60);
        if (input.sender.photoURL) updates.userAPhotoURL = input.sender.photoURL.slice(0, 500);
      } else {
        updates.userBDisplayName = (input.sender.displayName || 'Creator').slice(0, 100);
        if (input.sender.handle) updates.userBHandle = input.sender.handle.slice(0, 60);
        if (input.sender.photoURL) updates.userBPhotoURL = input.sender.photoURL.slice(0, 500);
      }
      batch.update(convRef, updates);
    }

    batch.set(msgRef, {
      senderId: input.sender.uid,
      senderDisplayName: (input.sender.displayName || 'Creator').slice(0, 100),
      body: cleanBody,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return convId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `conversations/${convId}`);
  }
}

export async function markConversationRead(
  conversation: DirectConversationItem,
  currentUid: string
): Promise<void> {
  const isUserA = conversation.userAId === currentUid;
  const unread = isUserA ? conversation.userAUnreadCount : conversation.userBUnreadCount;
  if (!unread || unread <= 0) return;
  try {
    await updateDoc(doc(db, 'conversations', conversation.id), {
      ...(isUserA ? { userAUnreadCount: 0 } : { userBUnreadCount: 0 }),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // non-fatal read receipt update
  }
}

export async function deleteDirectMessage(conversationId: string, messageId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'conversations', conversationId, 'messages', messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `conversations/${conversationId}/messages/${messageId}`);
  }
}

export async function deleteUserAccountDocs(uid: string): Promise<void> {
  if (!isValidStableId(uid)) {
    throw new Error('Invalid user identifier.');
  }
  await deleteDoc(doc(db, 'publicProfiles', uid)).catch(() => undefined);
  await deleteDoc(doc(db, 'users', uid)).catch(() => undefined);
}

// ---------------------------------------------------------------------------
// Cloud-Synced Shared Media (Cross-user / cross-device fallback streaming)
// ---------------------------------------------------------------------------
const CLOUD_CHUNK_CHARS = 480_000; // ~360 KB raw per chunk doc, safely < 1 MiB doc cap
const MAX_CLOUD_CHUNKS = 128; // ~45 MB cloud fallback cap
const CHUNKS_PER_BATCH = 10; // ~4.8 MB per batch, safely under Firestore 10 MiB batch cap

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function saveCloudSharedMedia(input: {
  fileId: string;
  ownerId: string;
  mimeType: string;
  mediaType: MediaCategory;
  bytes: Uint8Array;
  isPublicFeed: boolean;
}): Promise<void> {
  if (!isValidStableId(input.fileId) || !isValidStableId(input.ownerId)) {
    throw new Error('Invalid media identifier.');
  }
  const base64 = uint8ToBase64(input.bytes);
  const chunks: string[] = [];
  for (let i = 0; i < base64.length; i += CLOUD_CHUNK_CHARS) {
    chunks.push(base64.slice(i, i + CLOUD_CHUNK_CHARS));
  }
  if (chunks.length === 0 || chunks.length > MAX_CLOUD_CHUNKS || input.bytes.byteLength > 64 * 1024 * 1024) {
    throw new Error('Media exceeds browser-only cloud preview limit.');
  }

  const manifestRef = doc(db, 'sharedMedia', input.fileId);
  try {
    // Batch 0: manifest + first CHUNKS_PER_BATCH chunks
    const firstBatch = writeBatch(db);
    firstBatch.set(manifestRef, {
      ownerId: input.ownerId,
      fileId: input.fileId,
      mimeType: input.mimeType.slice(0, 100),
      mediaType: input.mediaType,
      sizeBytes: input.bytes.byteLength,
      chunkCount: chunks.length,
      isPublicFeed: input.isPublicFeed,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const firstSliceEnd = Math.min(chunks.length, CHUNKS_PER_BATCH);
    for (let index = 0; index < firstSliceEnd; index += 1) {
      const chunkId = `chk_${String(index).padStart(4, '0')}`;
      const chunkRef = doc(db, 'sharedMedia', input.fileId, 'chunks', chunkId);
      firstBatch.set(chunkRef, {
        ownerId: input.ownerId,
        index,
        data: chunks[index],
        createdAt: serverTimestamp(),
      });
    }
    await firstBatch.commit();

    // Subsequent sequential batches of CHUNKS_PER_BATCH chunks
    for (let start = firstSliceEnd; start < chunks.length; start += CHUNKS_PER_BATCH) {
      const nextBatch = writeBatch(db);
      const end = Math.min(chunks.length, start + CHUNKS_PER_BATCH);
      for (let index = start; index < end; index += 1) {
        const chunkId = `chk_${String(index).padStart(4, '0')}`;
        const chunkRef = doc(db, 'sharedMedia', input.fileId, 'chunks', chunkId);
        nextBatch.set(chunkRef, {
          ownerId: input.ownerId,
          index,
          data: chunks[index],
          createdAt: serverTimestamp(),
        });
      }
      await nextBatch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `sharedMedia/${input.fileId}`);
  }
}

export async function markCloudSharedMediaPublic(fileId: string): Promise<boolean> {
  if (!isValidStableId(fileId)) return false;
  try {
    const manifestRef = doc(db, 'sharedMedia', fileId);
    const snap = await getDoc(manifestRef);
    if (!snap.exists()) return false;
    if (snap.data()?.isPublicFeed === true) return true;
    await updateDoc(manifestRef, {
      isPublicFeed: true,
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch {
    return false;
  }
}

export async function loadCloudSharedMediaBlob(
  fileId: string
): Promise<{ blob: Blob; mimeType: string; mediaType: MediaCategory; sizeBytes: number } | null> {
  if (!isValidStableId(fileId)) return null;
  try {
    const manifestRef = doc(db, 'sharedMedia', fileId);
    const manifestSnap = await getDoc(manifestRef);
    if (!manifestSnap.exists()) return null;
    const manifest = manifestSnap.data() as {
      mimeType: string;
      mediaType: MediaCategory;
      sizeBytes: number;
      chunkCount: number;
    };
    const chunksSnap = await getDocs(
      query(collection(db, 'sharedMedia', fileId, 'chunks'), limit(MAX_CLOUD_CHUNKS))
    );
    if (chunksSnap.empty) return null;
    const ordered = chunksSnap.docs
      .map((d) => d.data() as { index: number; data: string })
      .sort((a, b) => a.index - b.index);
    const fullB64 = ordered.map((c) => c.data).join('');
    const bytes = base64ToUint8(fullB64);
    const blob = new Blob([bytes.buffer as ArrayBuffer], {
      type: manifest.mimeType || 'application/octet-stream',
    });
    return {
      blob,
      mimeType: manifest.mimeType || 'application/octet-stream',
      mediaType: manifest.mediaType || 'image',
      sizeBytes: blob.size || manifest.sizeBytes,
    };
  } catch {
    return null;
  }
}

export async function deleteCloudSharedMedia(fileId: string): Promise<void> {
  if (!isValidStableId(fileId)) return;
  try {
    const manifestRef = doc(db, 'sharedMedia', fileId);
    const chunksSnap = await getDocs(query(collection(db, 'sharedMedia', fileId, 'chunks'), limit(MAX_CLOUD_CHUNKS)));
    const batch = writeBatch(db);
    chunksSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(manifestRef);
    await batch.commit();
  } catch {
    // Non-fatal cleanup if manifest does not exist
  }
}

