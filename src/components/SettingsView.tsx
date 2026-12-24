import { useState, type FormEvent } from 'react';
import { Download, Monitor, Moon, Shield, Sun, Trash2 } from 'lucide-react';
import {
  buildUserDatabaseExport,
  revokeUserSession,
  triggerJsonDownload,
  updateUserProfile,
} from '../services/database';
import { formatBytes } from '../shared/mediaConfig';
import type {
  NotificationPrefs,
  ThemePreference,
  UserProfile,
  UserSessionItem,
} from '../types/models';
import { ConfirmDialog } from './ConfirmDialog';
import { useToast } from './ToastProvider';

interface SettingsViewProps {
  profile: UserProfile;
  usedBytes: number;
  sessions: UserSessionItem[];
  currentSessionId: string | null;
  theme: 'light' | 'dark';
  onSetTheme: (theme: 'light' | 'dark') => void;
  onRefresh: () => void;
  onDeleteAccount: () => Promise<void>;
}

export function SettingsView({
  profile,
  usedBytes,
  sessions,
  currentSessionId,
  theme,
  onSetTheme,
  onRefresh,
  onDeleteAccount,
}: SettingsViewProps) {
  const { notify } = useToast();
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [handle, setHandle] = useState(profile.handle || '');
  const [saving, setSaving] = useState(false);
  const [prefs, setPrefs] = useState<NotificationPrefs>(
    profile.notificationPrefs || {
      uploads: true,
      shares: true,
      storageAlerts: true,
      securityAlerts: true,
    }
  );
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(Boolean(profile.twoFactorEnabled));
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);

  const usagePct = Math.min(
    100,
    Math.round((usedBytes / Math.max(1, profile.storageQuotaBytes)) * 100)
  );

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!displayName.trim()) return;
    setSaving(true);
    try {
      await updateUserProfile(profile.uid, {
        displayName: displayName.trim(),
        handle: handle.trim().toLowerCase().replace(/[^a-z0-9_]/g, ''),
        theme: theme as ThemePreference,
        notificationPrefs: prefs,
        twoFactorEnabled,
      });
      notify('Settings saved', 'success');
      onRefresh();
    } catch {
      notify('Could not save settings', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleRevokeSession(session: UserSessionItem) {
    try {
      await revokeUserSession(session.id);
      notify('Session revoked', 'success', session.deviceLabel);
      onRefresh();
    } catch {
      notify('Could not revoke session', 'error');
    }
  }

  async function handleExportMyData() {
    setExporting(true);
    try {
      const bundle = await buildUserDatabaseExport(profile);
      triggerJsonDownload(bundle, `visual-vibes-my-data-${bundle.exportedAt.slice(0, 10)}.json`);
      notify('Data export downloaded', 'success', `${bundle.counts.mediaFiles} files included`);
    } catch {
      notify('Could not export your data', 'error');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="max-w-4xl space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Settings
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Manage your profile, preferences, security controls, active sessions, and storage quota.
        </p>
      </div>

      {/* Profile & Preferences Form */}
      <form
        onSubmit={handleSaveProfile}
        className="rounded-xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] p-6 space-y-6"
      >
        <div className="flex items-center gap-4">
          {profile.photoURL ? (
            <img
              src={profile.photoURL}
              alt={profile.displayName}
              referrerPolicy="no-referrer"
              className="h-14 w-14 rounded-full object-cover border border-slate-200 dark:border-[#232D45]"
            />
          ) : (
            <div className="h-14 w-14 rounded-full bg-[#0891B2]/15 text-[#0891B2] dark:text-[#22D3EE] flex items-center justify-center text-lg font-bold">
              {profile.displayName.charAt(0).toUpperCase()}
            </div>
          )}
          <div>
            <p className="text-sm font-semibold">{profile.displayName}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {profile.email} · Role: {profile.role}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Display name
            </label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={100}
              required
              className="w-full rounded-lg border border-slate-300 dark:border-[#232D45] bg-white dark:bg-[#0B0E17] px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Handle
            </label>
            <input
              type="text"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              maxLength={40}
              className="w-full rounded-lg border border-slate-300 dark:border-[#232D45] bg-white dark:bg-[#0B0E17] px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
            />
          </div>
        </div>

        <div className="border-t border-slate-200 dark:border-[#232D45] pt-5">
          <h2 className="text-sm font-semibold mb-3">Appearance</h2>
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#171E30]">
            <button
              type="button"
              onClick={() => onSetTheme('light')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
                theme === 'light'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Sun className="h-3.5 w-3.5" />
              Light
            </button>
            <button
              type="button"
              onClick={() => onSetTheme('dark')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
                theme === 'dark'
                  ? 'bg-[#0B0E17] text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Moon className="h-3.5 w-3.5" />
              Dark
            </button>
          </div>
        </div>

        <div className="border-t border-slate-200 dark:border-[#232D45] pt-5 space-y-3">
          <h2 className="text-sm font-semibold">Notifications</h2>
          {(
            [
              ['uploads', 'Upload completion and failure alerts'],
              ['shares', 'New private shares and link activity'],
              ['storageAlerts', 'Storage quota threshold warnings'],
              ['securityAlerts', 'Security events and new sign-ins'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={prefs[key]}
                onChange={(e) => setPrefs((p) => ({ ...p, [key]: e.target.checked }))}
                className="rounded border-slate-300 text-[#D96B0F] focus:ring-[#D96B0F]"
              />
              <span>{label}</span>
            </label>
          ))}
        </div>

        <div className="border-t border-slate-200 dark:border-[#232D45] pt-5 flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-[#0891B2] dark:text-[#22D3EE]" />
              <h2 className="text-sm font-semibold">Two-factor authentication preference</h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-lg">
              Account sign-in inherits your Google Account 2-Step Verification. Toggle this reminder to flag 2FA enforcement in your workspace profile.
            </p>
          </div>
          <input
            type="checkbox"
            checked={twoFactorEnabled}
            onChange={(e) => setTwoFactorEnabled(e.target.checked)}
            aria-label="Toggle two-factor authentication preference"
            className="mt-1 h-4 w-4 rounded border-slate-300 text-[#D96B0F]"
          />
        </div>

        <div className="pt-2">
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 text-sm font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg transition-colors disabled:opacity-60"
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </form>

      {/* Storage Usage */}
      <section className="rounded-xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] p-6">
        <h2 className="text-sm font-semibold mb-1">Storage usage</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mb-3">
          {formatBytes(usedBytes)} used of {formatBytes(profile.storageQuotaBytes)} ({usagePct}%)
        </p>
        <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-[#171E30] overflow-hidden">
          <div
            className={`h-full ${usagePct > 85 ? 'bg-rose-500' : 'bg-[#0891B2] dark:bg-[#22D3EE]'}`}
            style={{ width: `${Math.max(usagePct, usedBytes > 0 ? 2 : 0)}%` }}
          />
        </div>
      </section>

      {/* Active Sessions */}
      <section className="rounded-xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] p-6 space-y-3">
        <h2 className="text-sm font-semibold">Active sessions</h2>
        {sessions.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">No session history recorded.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-[#1B2336]">
            {sessions.map((sess) => {
              const isCurrent = sess.id === currentSessionId;
              return (
                <div key={sess.id} className="py-3 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <Monitor className="h-4 w-4 text-slate-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {sess.deviceLabel}
                        {isCurrent ? ' (Current)' : ''}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {sess.isRevoked ? 'Revoked' : 'Active'} ·{' '}
                        {sess.lastActiveAt ? sess.lastActiveAt.toDate().toLocaleString() : 'Now'}
                      </p>
                    </div>
                  </div>
                  {!sess.isRevoked && !isCurrent && (
                    <button
                      type="button"
                      onClick={() => handleRevokeSession(sess)}
                      className="text-xs font-medium text-rose-500 hover:underline shrink-0"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Portable Data Export */}
      <section className="vv-glass rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold">Export my data</h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-md">
            Download a portable backup of your profile, folders, file details, and sharing history.
          </p>
        </div>
        <button
          type="button"
          disabled={exporting}
          onClick={() => void handleExportMyData()}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-slate-300 dark:border-white/15 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 transition-colors whitespace-nowrap self-start sm:self-auto disabled:opacity-60"
        >
          <Download className="h-3.5 w-3.5" />
          <span>{exporting ? 'Preparing...' : 'Download JSON'}</span>
        </button>
      </section>

      {/* Danger Zone */}
      <section className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-[#111624] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-rose-600 dark:text-rose-400">
            Delete account
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-md">
            Permanently deletes your profile, uploaded files, and shared links, then signs you out.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowDeleteConfirm(true)}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>Delete Account</span>
        </button>
      </section>

      <ConfirmDialog
        open={showDeleteConfirm}
        title="Delete your VISUAL VIBES account?"
        description="This permanently removes your files, active share links, and profile metadata. This action cannot be undone."
        confirmLabel="Yes, delete account"
        destructive
        busy={deleting}
        onCancel={() => setShowDeleteConfirm(false)}
        onConfirm={async () => {
          setDeleting(true);
          try {
            await onDeleteAccount();
          } finally {
            setDeleting(false);
            setShowDeleteConfirm(false);
          }
        }}
      />
    </div>
  );
}
