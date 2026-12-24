import { useState } from 'react';
import { Copy, ExternalLink, Eye, Link2, Trash2, Users } from 'lucide-react';
import {
  revokeServerPrivateShare,
  revokeServerShareLink,
} from '../lib/apiClient';
import {
  revokePrivateShareDoc,
  updateMediaFile,
  updateSharedLinkDoc,
} from '../lib/firestoreService';
import { formatBytes } from '../shared/mediaConfig';
import type {
  MediaFileItem,
  SharedLinkItem,
  SharingPermissionItem,
} from '../types/models';
import { useToast } from './ToastProvider';

interface SharedViewProps {
  sharedLinks: SharedLinkItem[];
  outgoingShares: SharingPermissionItem[];
  sharedWithMe: SharingPermissionItem[];
  onRefresh: () => void;
  onPreviewSharedWithMe: (perm: SharingPermissionItem) => void;
}

export function SharedView({
  sharedLinks,
  outgoingShares,
  sharedWithMe,
  onRefresh,
  onPreviewSharedWithMe,
}: SharedViewProps) {
  const { notify } = useToast();
  const [tab, setTab] = useState<'links' | 'outgoing' | 'incoming'>('links');

  async function handleCopyLink(token: string) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/share/${token}`);
      notify('Share link copied', 'success');
    } catch {
      notify('Could not copy link', 'error');
    }
  }

  async function handleRevokeLink(link: SharedLinkItem) {
    try {
      await revokeServerShareLink(link.token);
      await updateSharedLinkDoc(link.id, { isRevoked: true });
      const stillActive = sharedLinks.some(
        (l) => l.fileId === link.fileId && l.id !== link.id && !l.isRevoked
      );
      if (!stillActive) {
        await updateMediaFile(link.fileId, { isPublicShared: false });
      }
      notify('Public link revoked', 'success');
      onRefresh();
    } catch (err) {
      notify('Could not revoke link', 'error', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleRevokePrivate(perm: SharingPermissionItem) {
    try {
      await revokeServerPrivateShare(perm.id);
      await revokePrivateShareDoc(perm.id);
      notify('Private access revoked', 'success', perm.recipientEmail);
      onRefresh();
    } catch (err) {
      notify('Could not revoke access', 'error', err instanceof Error ? err.message : undefined);
    }
  }

  const activeLinks = sharedLinks.filter((l) => !l.isRevoked);
  const activeOutgoing = outgoingShares.filter((p) => !p.isRevoked);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Shared
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Manage public share links, outgoing private permissions, and files shared with you.
        </p>
      </div>

      <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#171E30]">
        <button
          type="button"
          onClick={() => setTab('links')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            tab === 'links'
              ? 'bg-white dark:bg-[#0B0E17] text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Public Links ({activeLinks.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('outgoing')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            tab === 'outgoing'
              ? 'bg-white dark:bg-[#0B0E17] text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Shared by Me ({activeOutgoing.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('incoming')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            tab === 'incoming'
              ? 'bg-white dark:bg-[#0B0E17] text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Shared with Me ({sharedWithMe.length})
        </button>
      </div>

      {tab === 'links' && (
        <div className="rounded-xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] overflow-x-auto">
          {sharedLinks.length === 0 ? (
            <div className="py-14 px-6 text-center">
              <Link2 className="h-7 w-7 text-slate-400 mx-auto mb-3" />
              <p className="text-sm font-medium">No share links created yet</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Open any file in My Files and click Share to generate a controlled public link.
              </p>
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#232D45] text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-medium">File</th>
                  <th className="py-3 px-4 font-medium">Protection</th>
                  <th className="py-3 px-4 font-medium">Downloads</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1B2336]">
                {sharedLinks.map((link) => (
                  <tr key={link.id} className="hover:bg-slate-50 dark:hover:bg-[#171E30]/50">
                    <td className="py-3 px-4 font-medium max-w-[220px] truncate">
                      {link.fileName}
                    </td>
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400">
                      {link.isPasswordProtected ? 'Password required' : 'Link token'}
                      {link.expiresAt
                        ? ` · Exp ${new Date(link.expiresAt).toLocaleDateString()}`
                        : ''}
                    </td>
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400">
                      {link.allowDownload ? 'Allowed' : 'View only'}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={
                          link.isRevoked
                            ? 'text-slate-400'
                            : 'text-emerald-600 dark:text-emerald-400 font-medium'
                        }
                      >
                        {link.isRevoked ? 'Revoked' : 'Active'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {!link.isRevoked && (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleCopyLink(link.token)}
                            aria-label="Copy link"
                            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-[#171E30]"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <a
                            href={`/share/${link.token}`}
                            target="_blank"
                            rel="noreferrer"
                            aria-label="Open share link"
                            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-[#171E30]"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                          <button
                            type="button"
                            onClick={() => handleRevokeLink(link)}
                            aria-label="Revoke link"
                            className="p-1.5 rounded text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'outgoing' && (
        <div className="rounded-xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] overflow-x-auto">
          {outgoingShares.length === 0 ? (
            <div className="py-14 px-6 text-center">
              <Users className="h-7 w-7 text-slate-400 mx-auto mb-3" />
              <p className="text-sm font-medium">No private shares sent</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Grant specific registered users view or download permissions from any file's Share dialog.
              </p>
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#232D45] text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-medium">File</th>
                  <th className="py-3 px-4 font-medium">Recipient</th>
                  <th className="py-3 px-4 font-medium">Permission</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1B2336]">
                {outgoingShares.map((perm) => (
                  <tr key={perm.id}>
                    <td className="py-3 px-4 font-medium">{perm.fileName}</td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                      {perm.recipientEmail}
                    </td>
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400">
                      {perm.permission === 'download' ? 'View & download' : 'Read-only'}
                    </td>
                    <td className="py-3 px-4">
                      <span className={perm.isRevoked ? 'text-slate-400' : 'text-emerald-600 dark:text-emerald-400 font-medium'}>
                        {perm.isRevoked ? 'Revoked' : 'Active'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {!perm.isRevoked && (
                        <button
                          type="button"
                          onClick={() => handleRevokePrivate(perm)}
                          className="text-xs font-medium text-rose-500 hover:underline"
                        >
                          Revoke
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'incoming' && (
        <div className="rounded-xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] overflow-x-auto">
          {sharedWithMe.length === 0 ? (
            <div className="py-14 px-6 text-center">
              <Users className="h-7 w-7 text-slate-400 mx-auto mb-3" />
              <p className="text-sm font-medium">Nothing shared with you yet</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Files privately shared to your verified email will appear here automatically.
              </p>
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#232D45] text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-medium">File</th>
                  <th className="py-3 px-4 font-medium">Shared by</th>
                  <th className="py-3 px-4 font-medium text-right">Size</th>
                  <th className="py-3 px-4 font-medium">Permission</th>
                  <th className="py-3 px-4 font-medium text-right">Open</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1B2336]">
                {sharedWithMe.map((perm) => (
                  <tr key={perm.id}>
                    <td className="py-3 px-4 font-medium">{perm.fileName}</td>
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400">
                      {perm.ownerEmail}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {formatBytes(perm.sizeBytes)}
                    </td>
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400">
                      {perm.permission === 'download' ? 'View & download' : 'Read-only'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onPreviewSharedWithMe(perm)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0891B2] dark:text-[#22D3EE] hover:underline"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Preview</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}

export function permissionToMediaStub(perm: SharingPermissionItem): MediaFileItem {
  const ext = perm.fileName.includes('.') ? `.${perm.fileName.split('.').pop()}` : '';
  return {
    id: perm.fileId,
    ownerId: perm.ownerId,
    name: perm.fileName,
    originalName: perm.fileName,
    mimeType: `${perm.mediaType}/*`,
    extension: ext,
    mediaType: perm.mediaType,
    sizeBytes: perm.sizeBytes,
    sha256: '',
    storageKey: '',
    status: 'ready',
    scanStatus: 'clean',
    isFavourite: false,
    isTrashed: false,
    isPublicShared: false,
  };
}
