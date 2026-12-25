import type { Timestamp } from 'firebase/firestore';
import type { MediaCategory } from '../shared/mediaConfig';

export type UserRole = 'user' | 'admin';
export type UserStatus = 'active' | 'suspended';
export type ThemePreference = 'light' | 'dark' | 'system';
export type UploadStatus = 'pending' | 'uploading' | 'paused' | 'processing' | 'ready' | 'failed' | 'quarantined';
export type ScanStatus = 'clean' | 'pending' | 'quarantined';
export type SharePermissionLevel = 'view' | 'download';

export interface NotificationPrefs {
  uploads: boolean;
  shares: boolean;
  storageAlerts: boolean;
  securityAlerts: boolean;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  handle?: string;
  photoURL?: string;
  role: UserRole;
  status: UserStatus;
  storageQuotaBytes: number;
  storageUsedBytes: number;
  theme?: ThemePreference;
  twoFactorEnabled?: boolean;
  canPost?: boolean;
  notificationPrefs?: NotificationPrefs;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  lastLoginAt?: Timestamp;
}

export interface FolderItem {
  id: string;
  ownerId: string;
  name: string;
  parentId?: string;
  color?: string;
  isTrashed: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CollectionItem {
  id: string;
  ownerId: string;
  name: string;
  description?: string;
  coverFileId?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface MediaFileItem {
  id: string;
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
  collectionId?: string;
  status: UploadStatus;
  scanStatus: ScanStatus;
  isFavourite: boolean;
  isTrashed: boolean;
  isPublicShared: boolean;
  description?: string;
  tags?: string[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  lastAccessedAt?: Timestamp;
}

export interface SharedLinkItem {
  id: string;
  ownerId: string;
  fileId: string;
  fileName: string;
  mediaType: MediaCategory;
  token: string;
  isPasswordProtected: boolean;
  allowDownload: boolean;
  expiresAt?: string;
  isRevoked: boolean;
  accessCount: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface SharingPermissionItem {
  id: string;
  ownerId: string;
  ownerEmail: string;
  fileId: string;
  fileName: string;
  mediaType: MediaCategory;
  sizeBytes: number;
  recipientEmail: string;
  permission: SharePermissionLevel;
  isRevoked: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface UploadJobItem {
  id: string;
  ownerId: string;
  fileId?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  bytesUploaded: number;
  status: UploadStatus;
  errorMessage?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface NotificationItem {
  id: string;
  ownerId: string;
  type: 'upload' | 'share' | 'storage' | 'security' | 'account';
  title: string;
  message: string;
  isRead: boolean;
  relatedFileId?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ReportItem {
  id: string;
  reporterId: string;
  reporterEmail: string;
  targetType: 'file' | 'share_link' | 'user';
  targetId: string;
  targetName: string;
  reason: string;
  details?: string;
  status: 'open' | 'reviewing' | 'resolved' | 'dismissed';
  resolutionNote?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AuditLogItem {
  id: string;
  actorId: string;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  summary: string;
  severity: 'info' | 'warning' | 'critical';
  createdAt?: Timestamp;
}

export interface UserSessionItem {
  id: string;
  ownerId: string;
  deviceLabel: string;
  browser: string;
  os: string;
  isRevoked: boolean;
  createdAt?: Timestamp;
  lastActiveAt?: Timestamp;
}

export interface PlatformSettingItem {
  defaultQuotaBytes: number;
  maxFileSizeBytes: number;
  allowPublicLinks: boolean;
  requireScanBeforeShare: boolean;
  maintenanceMode: boolean;
  updatedAt?: Timestamp;
  updatedBy: string;
}

export interface FeedPostItem {
  id: string;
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
  allowDownload: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface FeedCommentItem {
  id: string;
  authorId: string;
  authorDisplayName: string;
  authorHandle?: string;
  body: string;
  createdAt?: Timestamp;
}

export interface PublicProfileItem {
  uid: string;
  displayName: string;
  handle?: string;
  photoURL?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface DirectConversationItem {
  id: string;
  participantIds: string[];
  userAId: string;
  userADisplayName: string;
  userAHandle?: string;
  userAPhotoURL?: string;
  userAUnreadCount: number;
  userBId: string;
  userBDisplayName: string;
  userBHandle?: string;
  userBPhotoURL?: string;
  userBUnreadCount: number;
  lastMessageText: string;
  lastMessageSenderId: string;
  lastMessageAt?: Timestamp;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface DirectMessageItem {
  id: string;
  senderId: string;
  senderDisplayName: string;
  body: string;
  createdAt?: Timestamp;
}

export type AppView =
  | 'overview'
  | 'feed'
  | 'profile'
  | 'messages'
  | 'files'
  | 'recent'
  | 'shared'
  | 'favourites'
  | 'trash'
  | 'uploads'
  | 'settings'
  | 'help'
  | 'admin';

export interface ActiveUploadTask {
  localId: string;
  file: File;
  fileName: string;
  folderId?: string;
  sizeBytes: number;
  bytesUploaded: number;
  progress: number;
  status: UploadStatus;
  error?: string;
  uploadId?: string;
  chunkSizeBytes?: number;
  totalChunks?: number;
  nextChunkIndex?: number;
  abortController?: AbortController;
  isDuplicate?: boolean;
}
