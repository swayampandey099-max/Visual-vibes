import type { VerifiedUser } from './authMiddleware.ts';
import type {
  ServerFeedPost,
  ServerMediaRecord,
  ServerMetaState,
  ServerShareLink,
} from './storageStore.ts';

/**
 * FILE PERMISSION LAYER ONLY.
 * Strictly evaluates authorization to access, stream, download, mutate, or publish
 * binary objects in object storage. Independent of authentication transport and
 * database document rules.
 */
export interface MediaAccessDecision {
  allowed: boolean;
  allowDownload: boolean;
  reason?: string;
}

export function canAccessMediaObject(
  state: ServerMetaState,
  record: ServerMediaRecord,
  user: VerifiedUser,
  requestDownload: boolean
): MediaAccessDecision {
  const isOwner = record.ownerUid === user.uid;
  const privateShare = Object.values(state.privateShares).find(
    (p) =>
      p.fileId === record.fileId &&
      !p.isRevoked &&
      user.emailVerified &&
      p.recipientEmail === user.email
  );

  if (!isOwner && !user.isAdmin && !privateShare) {
    return {
      allowed: false,
      allowDownload: false,
      reason: 'You do not have permission to access this file.',
    };
  }

  const allowDownload = isOwner || user.isAdmin || privateShare?.permission === 'download';
  if (requestDownload && !allowDownload) {
    return {
      allowed: false,
      allowDownload: false,
      reason: 'Download permission is not granted for this file.',
    };
  }

  return { allowed: true, allowDownload };
}

export function canMutateMediaObject(
  record: ServerMediaRecord,
  user: VerifiedUser
): boolean {
  return record.ownerUid === user.uid || user.isAdmin;
}

export function canMutateFeedPost(
  post: ServerFeedPost,
  user: VerifiedUser
): boolean {
  return post.ownerUid === user.uid || user.isAdmin;
}

export function isShareLinkActive(
  link: ServerShareLink | undefined
): { active: boolean; status: number; error?: string } {
  if (!link) {
    return { active: false, status: 404, error: 'This shared link does not exist.' };
  }
  if (link.isRevoked) {
    return { active: false, status: 410, error: 'This shared link has been revoked by its owner.' };
  }
  if (link.expiresAt && new Date(link.expiresAt).getTime() < Date.now()) {
    return { active: false, status: 410, error: 'This shared link has expired.' };
  }
  return { active: true, status: 200 };
}
