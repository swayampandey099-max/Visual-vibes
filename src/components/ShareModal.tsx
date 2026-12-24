import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, Info, Link2, Lock, Trash2, UserPlus, X } from 'lucide-react';
import {
  createServerPrivateShare,
  createServerShareLink,
  probeBackendHealth,
  revokeServerPrivateShare,
  revokeServerShareLink,
} from '../lib/apiClient';
import {
  createAuditLog,
  makeSafeId,
  revokePrivateShareDoc,
  savePrivateShareDoc,
  saveSharedLink,
  updateMediaFile,
  updateSharedLinkDoc,
} from '../services/database';
import type { MediaFileItem, SharedLinkItem, SharingPermissionItem } from '../types/models';
import { useToast } from './ToastProvider';

interface ShareModalProps {
  file: MediaFileItem | null;
  currentUserId: string;
  currentUserEmail: string;
  existingLinks: SharedLinkItem[];
  existingPermissions: SharingPermissionItem[];
  onClose: () => void;
  onChanged: () => void;
}

export function ShareModal({
  file,
  currentUserId,
  currentUserEmail,
  existingLinks,
  existingPermissions,
  onClose,
  onChanged,
}: ShareModalProps) {
  const { notify } = useToast();
  const [tab, setTab] = useState<'public' | 'private'>('public');

  // Public link form state — protected view-only by default
  const [allowDownload, setAllowDownload] = useState(false);
  const [linkPassword, setLinkPassword] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [creatingLink, setCreatingLink] = useState(false);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  // Private share form state
  const [recipientEmail, setRecipientEmail] = useState('');
  const [permission, setPermission] = useState<'view' | 'download'>('view');
  const [sharingPrivate, setSharingPrivate] = useState(false);
  const [backendOnline, setBackendOnline] = useState(true);

  useEffect(() => {
    if (!file) return;
    let active = true;
    probeBackendHealth().then((ok) => {
      if (active) setBackendOnline(ok);
    });
    return () => {
      active = false;
    };
  }, [file]);

  if (!file) return null;

  const fileLinks = existingLinks.filter((l) => l.fileId === file.id);
  const filePerms = existingPermissions.filter((p) => p.fileId === file.id && !p.isRevoked);

  function buildShareUrl(token: string) {
    return `${window.location.origin}/share/${token}`;
  }

  async function handleCopy(token: string) {
    try {
      await navigator.clipboard.writeText(buildShareUrl(token));
      setCopiedToken(token);
      notify('Share link copied', 'success');
      setTimeout(() => setCopiedToken(null), 2000);
    } catch {
      notify('Copy failed', 'error', 'Please copy the URL manually.');
    }
  }

  async function handleCreatePublicLink(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    setCreatingLink(true);
    try {
      const linkId = makeSafeId('lnk');
      const isoExpiry = expiresAt ? new Date(expiresAt).toISOString() : undefined;
      const serverLink = await createServerShareLink({
        linkId,
        fileId: file.id,
        allowDownload,
        password: linkPassword.trim() || undefined,
        expiresAt: isoExpiry,
      });

      await saveSharedLink({
        linkId,
        ownerId: currentUserId,
        fileId: file.id,
        fileName: file.name,
        mediaType: file.mediaType,
        token: serverLink.token,
        isPasswordProtected: serverLink.isPasswordProtected,
        allowDownload: serverLink.allowDownload,
        expiresAt: serverLink.expiresAt || undefined,
      });

      await updateMediaFile(file.id, { isPublicShared: true });
      await createAuditLog({
        actorId: currentUserId,
        actorEmail: currentUserEmail,
        action: 'share.link_created',
        resourceType: 'mediaFile',
        resourceId: file.id,
        summary: `Created public share link for "${file.name}"`,
        severity: 'info',
      });

      setLinkPassword('');
      setExpiresAt('');
      notify('Share link created', 'success', 'Link is active and server-verified.');
      onChanged();
    } catch (err) {
      notify('Could not create link', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setCreatingLink(false);
    }
  }

  async function handleRevokeLink(link: SharedLinkItem) {
    if (!file) return;
    try {
      await revokeServerShareLink(link.token);
      await updateSharedLinkDoc(link.id, { isRevoked: true });
      const stillActive = fileLinks.some((l) => l.id !== link.id && !l.isRevoked);
      if (!stillActive) {
        await updateMediaFile(file.id, { isPublicShared: false });
      }
      await createAuditLog({
        actorId: currentUserId,
        actorEmail: currentUserEmail,
        action: 'share.link_revoked',
        resourceType: 'mediaFile',
        resourceId: file.id,
        summary: `Revoked public link for "${file.name}"`,
        severity: 'info',
      });
      notify('Share link revoked', 'success');
      onChanged();
    } catch (err) {
      notify('Could not revoke link', 'error', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleCreatePrivateShare(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    const cleanEmail = recipientEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      notify('Enter a valid recipient email', 'error');
      return;
    }
    setSharingPrivate(true);
    try {
      const permId = makeSafeId('prm');
      await createServerPrivateShare({
        permId,
        fileId: file.id,
        recipientEmail: cleanEmail,
        permission,
      });
      await savePrivateShareDoc({
        permId,
        ownerId: currentUserId,
        ownerEmail: currentUserEmail,
        fileId: file.id,
        fileName: file.name,
        mediaType: file.mediaType,
        sizeBytes: file.sizeBytes,
        recipientEmail: cleanEmail,
        permission,
      });
      await createAuditLog({
        actorId: currentUserId,
        actorEmail: currentUserEmail,
        action: 'share.private_granted',
        resourceType: 'mediaFile',
        resourceId: file.id,
        summary: `Shared "${file.name}" with ${cleanEmail} (${permission})`,
        severity: 'info',
      });
      setRecipientEmail('');
      notify('Private access granted', 'success', `${cleanEmail} can now ${permission} this file.`);
      onChanged();
    } catch (err) {
      notify('Could not share privately', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSharingPrivate(false);
    }
  }

  async function handleRevokePrivate(perm: SharingPermissionItem) {
    try {
      await revokeServerPrivateShare(perm.id);
      await revokePrivateShareDoc(perm.id);
      notify('Access revoked', 'success', `Removed access for ${perm.recipientEmail}.`);
      onChanged();
    } catch (err) {
      notify('Could not revoke access', 'error', err instanceof Error ? err.message : undefined);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
    >
      <div className="w-full max-w-xl rounded-2xl bg-white dark:bg-[#111624] border border-slate-200 dark:border-[#232D45] shadow-2xl overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-200 dark:border-[#232D45] flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id="share-modal-title" className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Share settings
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {file.name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-6 pt-5">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#171E30]">
            <button
              type="button"
              onClick={() => setTab('public')}
              className={`flex-1 inline-flex items-center justify-center gap-2 py-2 text-xs font-medium rounded-md transition-colors ${
                tab === 'public'
                  ? 'bg-white dark:bg-[#0B0E17] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>Public Links ({fileLinks.filter((l) => !l.isRevoked).length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('private')}
              className={`flex-1 inline-flex items-center justify-center gap-2 py-2 text-xs font-medium rounded-md transition-colors ${
                tab === 'private'
                  ? 'bg-white dark:bg-[#0B0E17] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>Private Access ({filePerms.length})</span>
            </button>
          </div>
        </div>

        <div className="p-6 max-h-[65vh] overflow-y-auto space-y-6">
          {tab === 'public' && (
            <>
              {!backendOnline && (
                <div className="rounded-xl border border-sky-300/60 dark:border-sky-800/60 bg-sky-50 dark:bg-sky-950/30 px-3.5 py-2.5 text-xs text-sky-900 dark:text-sky-200 flex items-start gap-2">
                  <Info className="h-4 w-4 shrink-0 mt-0.5 text-[#0891B2] dark:text-[#22D3EE]" />
                  <span>
                    Public links require the full-stack server. Open the live Workspace URL or Publish the app to generate public share links.
                  </span>
                </div>
              )}
              <form onSubmit={handleCreatePublicLink} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Password (optional)
                    </label>
                    <input
                      type="password"
                      value={linkPassword}
                      onChange={(e) => setLinkPassword(e.target.value)}
                      placeholder="Leave blank for open link"
                      className="w-full rounded-lg border border-slate-300 dark:border-[#232D45] bg-white dark:bg-[#0B0E17] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Expiration (optional)
                    </label>
                    <input
                      type="datetime-local"
                      value={expiresAt}
                      onChange={(e) => setExpiresAt(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-[#232D45] bg-white dark:bg-[#0B0E17] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
                    />
                  </div>
                </div>
                <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowDownload}
                    onChange={(e) => setAllowDownload(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-[#D96B0F] focus:ring-[#D96B0F]"
                  />
                  <span>
                    Allow downloads (leave unchecked for protected view-only streaming with watermarking)
                  </span>
                </label>
                <button
                  type="submit"
                  disabled={creatingLink}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg transition-colors disabled:opacity-60"
                >
                  {creatingLink ? 'Generating secure link...' : 'Generate Share Link'}
                </button>
              </form>

              <div className="border-t border-slate-200 dark:border-[#232D45] pt-4 space-y-2.5">
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Link history
                </h3>
                {fileLinks.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No public share links created for this file yet.
                  </p>
                ) : (
                  fileLinks.map((link) => (
                    <div
                      key={link.id}
                      className="flex items-center justify-between gap-3 py-2.5 border-b border-slate-100 dark:border-[#1B2336] last:border-0"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-mono text-xs text-slate-800 dark:text-slate-200 truncate">
                          /share/{link.token.slice(0, 14)}...
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                          {link.isRevoked ? 'Revoked' : 'Active'} ·{' '}
                          {link.isPasswordProtected ? 'Password required' : 'No password'} ·{' '}
                          {link.allowDownload ? 'Download allowed' : 'View only'}
                          {link.expiresAt
                            ? ` · Exp ${new Date(link.expiresAt).toLocaleDateString()}`
                            : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {!link.isRevoked && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleCopy(link.token)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#232D45] hover:bg-slate-100 dark:hover:bg-[#171E30]"
                            >
                              {copiedToken === link.token ? (
                                <Check className="h-3 w-3 text-emerald-500" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                              <span>{copiedToken === link.token ? 'Copied' : 'Copy'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRevokeLink(link)}
                              aria-label="Revoke share link"
                              className="p-1.5 rounded-md text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}

          {tab === 'private' && (
            <>
              <form onSubmit={handleCreatePrivateShare} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Recipient email
                    </label>
                    <input
                      type="email"
                      value={recipientEmail}
                      onChange={(e) => setRecipientEmail(e.target.value)}
                      required
                      placeholder="colleague@example.com"
                      className="w-full rounded-lg border border-slate-300 dark:border-[#232D45] bg-white dark:bg-[#0B0E17] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Permission
                    </label>
                    <select
                      value={permission}
                      onChange={(e) => setPermission(e.target.value as 'view' | 'download')}
                      className="w-full rounded-lg border border-slate-300 dark:border-[#232D45] bg-white dark:bg-[#0B0E17] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
                    >
                      <option value="view">View only</option>
                      <option value="download">Can download</option>
                    </select>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={sharingPrivate}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg transition-colors disabled:opacity-60"
                >
                  {sharingPrivate ? 'Granting access...' : 'Grant Private Access'}
                </button>
              </form>

              <div className="border-t border-slate-200 dark:border-[#232D45] pt-4 space-y-2.5">
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Authorized recipients
                </h3>
                {filePerms.length === 0 ? (
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <Lock className="h-3.5 w-3.5" />
                    <span>Only you can access this file right now.</span>
                  </div>
                ) : (
                  filePerms.map((perm) => (
                    <div
                      key={perm.id}
                      className="flex items-center justify-between gap-3 py-2.5 border-b border-slate-100 dark:border-[#1B2336] last:border-0"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                          {perm.recipientEmail}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {perm.permission === 'download' ? 'View & download' : 'Read-only view'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRevokePrivate(perm)}
                        className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline shrink-0"
                      >
                        Revoke
                      </button>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
