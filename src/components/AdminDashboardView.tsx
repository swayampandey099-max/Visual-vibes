import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { DatabaseBackup, Download, RefreshCw, ShieldAlert } from 'lucide-react';
import {
  createAdminBackupSnapshot,
  fetchAdminBackups,
  fetchAdminServerMetrics,
  fetchAdminStorageExport,
  type AdminServerMetrics,
  type BackupSnapshotSummary,
} from '../lib/apiClient';
import {
  adminListAllMedia,
  adminListAuditLogs,
  adminListReports,
  adminListUsers,
  adminResolveReport,
  adminSavePlatformSettings,
  adminUpdateUser,
  buildAdminDatabaseExport,
  getPlatformSettings,
  triggerJsonDownload,
} from '../services/database';
import { UPLOAD_LIMITS_SUMMARY, formatBytes } from '../shared/mediaConfig';
import type {
  AuditLogItem,
  MediaFileItem,
  PlatformSettingItem,
  ReportItem,
  UserProfile,
} from '../types/models';
import { useToast } from './ToastProvider';

interface AdminDashboardViewProps {
  currentAdminEmail: string;
}

export function AdminDashboardView({ currentAdminEmail }: AdminDashboardViewProps) {
  const { notify } = useToast();
  const [tab, setTab] = useState<'overview' | 'users' | 'reports' | 'audit' | 'backups' | 'settings'>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [allMedia, setAllMedia] = useState<MediaFileItem[]>([]);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [serverMetrics, setServerMetrics] = useState<AdminServerMetrics | null>(null);
  const [settings, setSettings] = useState<PlatformSettingItem | null>(null);
  const [snapshots, setSnapshots] = useState<BackupSnapshotSummary[]>([]);
  const [storageDriver, setStorageDriver] = useState('local-private-fs');
  const [backupBusy, setBackupBusy] = useState(false);

  const [quotaGbInput, setQuotaGbInput] = useState('2');
  const [maxFileMbInput, setMaxFileMbInput] = useState('5120');
  const [savingSettings, setSavingSettings] = useState(false);

  const [quotaModalUser, setQuotaModalUser] = useState<UserProfile | null>(null);
  const [quotaModalValue, setQuotaModalValue] = useState('2');
  const [savingQuota, setSavingQuota] = useState(false);

  const [reportModal, setReportModal] = useState<{
    report: ReportItem;
    status: ReportItem['status'];
  } | null>(null);
  const [reportModalNote, setReportModalNote] = useState('');
  const [savingReport, setSavingReport] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [u, m, r, a, srv, cfg, bkp] = await Promise.all([
        adminListUsers(),
        adminListAllMedia(),
        adminListReports(),
        adminListAuditLogs(),
        fetchAdminServerMetrics(),
        getPlatformSettings(),
        fetchAdminBackups().catch(() => ({ driver: 'local-private-fs', snapshots: [] })),
      ]);
      setUsers(u);
      setAllMedia(m);
      setReports(r);
      setAuditLogs(a);
      setServerMetrics(srv);
      setSettings(cfg);
      setSnapshots(bkp.snapshots);
      setStorageDriver(bkp.driver);
      setQuotaGbInput(String(Math.round((cfg.defaultQuotaBytes / (1024 * 1024 * 1024)) * 10) / 10));
      setMaxFileMbInput(String(Math.round(cfg.maxFileSizeBytes / (1024 * 1024))));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin console.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleToggleSuspend(user: UserProfile) {
    const nextStatus = user.status === 'active' ? 'suspended' : 'active';
    try {
      await adminUpdateUser(user.uid, { status: nextStatus });
      notify(`Account ${nextStatus}`, 'success', user.email);
      await loadAll();
    } catch {
      notify('Could not update account status', 'error');
    }
  }

  async function handleToggleCanPost(user: UserProfile) {
    const nextCanPost = !user.canPost;
    try {
      await adminUpdateUser(user.uid, { canPost: nextCanPost });
      notify(`Posting access ${nextCanPost ? 'granted (Approved)' : 'revoked'}`, 'success', user.email);
      await loadAll();
    } catch {
      notify('Could not update posting access', 'error');
    }
  }


  function openQuotaModal(user: UserProfile) {
    setQuotaModalUser(user);
    setQuotaModalValue(String(Math.max(0.5, Math.round((user.storageQuotaBytes / 1024 ** 3) * 10) / 10)));
  }

  async function handleConfirmQuota(e: FormEvent) {
    e.preventDefault();
    if (!quotaModalUser) return;
    const gb = Number(quotaModalValue);
    if (!Number.isFinite(gb) || gb < 0.1) {
      notify('Enter a valid quota in GB (minimum 0.1 GB)', 'error');
      return;
    }
    setSavingQuota(true);
    try {
      await adminUpdateUser(quotaModalUser.uid, { storageQuotaBytes: Math.round(gb * 1024 ** 3) });
      notify('Storage quota updated', 'success', `${quotaModalUser.email} → ${gb} GB`);
      setQuotaModalUser(null);
      await loadAll();
    } catch {
      notify('Could not update quota', 'error');
    } finally {
      setSavingQuota(false);
    }
  }

  function openReportModal(report: ReportItem, status: ReportItem['status']) {
    setReportModal({ report, status });
    setReportModalNote(report.resolutionNote || '');
  }

  async function handleConfirmReport(e: FormEvent) {
    e.preventDefault();
    if (!reportModal) return;
    setSavingReport(true);
    try {
      await adminResolveReport(reportModal.report.id, reportModal.status, reportModalNote.trim());
      notify('Report updated', 'success', `Status: ${reportModal.status}`);
      setReportModal(null);
      setReportModalNote('');
      await loadAll();
    } catch {
      notify('Could not update report', 'error');
    } finally {
      setSavingReport(false);
    }
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    if (!settings) return;
    setSavingSettings(true);
    try {
      await adminSavePlatformSettings(currentAdminEmail, {
        defaultQuotaBytes: Math.round(Math.max(0.1, Number(quotaGbInput)) * 1024 ** 3),
        maxFileSizeBytes: Math.round(Math.max(1, Number(maxFileMbInput)) * 1024 ** 2),
        allowPublicLinks: settings.allowPublicLinks,
        requireScanBeforeShare: settings.requireScanBeforeShare,
        maintenanceMode: settings.maintenanceMode,
      });
      notify('Platform settings updated', 'success');
      await loadAll();
    } catch {
      notify('Could not save settings', 'error');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleCreateSnapshot() {
    setBackupBusy(true);
    try {
      const snap = await createAdminBackupSnapshot();
      notify('Backup snapshot created', 'success', snap.fileName);
      await loadAll();
    } catch (err) {
      notify('Could not create snapshot', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleExportDatabase() {
    setBackupBusy(true);
    try {
      const bundle = await buildAdminDatabaseExport();
      const stamp = bundle.exportedAt.slice(0, 10);
      triggerJsonDownload(bundle, `visual-vibes-database-export-${stamp}.json`);
      notify('Database export downloaded', 'success', `${bundle.counts.mediaFiles} media records included`);
    } catch (err) {
      notify('Export failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleExportStorage() {
    setBackupBusy(true);
    try {
      const bundle = await fetchAdminStorageExport();
      const stamp = new Date().toISOString().slice(0, 10);
      triggerJsonDownload(bundle, `visual-vibes-storage-export-${stamp}.json`);
      notify('Storage metadata export downloaded', 'success');
    } catch (err) {
      notify('Export failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBackupBusy(false);
    }
  }

  const openReportsCount = reports.filter((r) => r.status === 'open' || r.status === 'reviewing').length;
  const totalBytesFromDb = allMedia.reduce((s, f) => s + f.sizeBytes, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Admin Console
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Role-restricted oversight for accounts, storage, reports, security events, and settings.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="clay-btn clay-btn-surface inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 rounded-xl cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl clay-island border border-white/60 w-fit">
        {(['overview', 'users', 'reports', 'audit', 'backups', 'settings'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-all whitespace-nowrap cursor-pointer ${
              tab === t
                ? 'clay-btn clay-btn-amber'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
            }`}
          >
            {t === 'reports' ? `Reports (${openReportsCount})` : t.charAt(0).toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-4 flex items-center gap-3 text-sm text-rose-700 dark:text-rose-300">
          <ShieldAlert className="h-5 w-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Registered users', value: String(users.length), sub: `${users.filter((u) => u.status === 'active').length} active` },
              { label: 'Total files', value: String(allMedia.length), sub: `${serverMetrics?.totalObjects ?? 0} binary objects` },
              { label: 'Storage stored', value: formatBytes(Math.max(totalBytesFromDb, serverMetrics?.totalBytesStored ?? 0)), sub: `${serverMetrics?.activeShareLinks ?? 0} active links` },
              { label: 'Open reports', value: String(openReportsCount), sub: `${serverMetrics?.quarantinedCount ?? 0} quarantined · ${serverMetrics?.uploadsRejected ?? 0} rejected` },
            ].map((stat) => (
              <div
                key={stat.label}
                className="clay-card rounded-2xl border border-white/60 p-5 shadow-md"
              >
                <p className="text-xs font-semibold text-slate-500">{stat.label}</p>
                <p className="text-2xl font-bold mt-2 tabular-nums text-slate-900">{stat.value}</p>
                <p className="text-xs text-slate-500 mt-1 tabular-nums font-medium">{stat.sub}</p>
              </div>
            ))}
          </div>

          <section className="clay-card rounded-3xl border border-white/60 p-6 shadow-lg">
            <h2 className="text-sm font-bold text-slate-900 mb-4">Recent server security events</h2>
            {!serverMetrics || serverMetrics.recentEvents.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No security events recorded on the media server yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#1B2336]">
                {serverMetrics.recentEvents.slice(0, 12).map((evt) => (
                  <div key={evt.id} className="py-2.5 flex items-start justify-between gap-4 text-xs">
                    <div>
                      <span className="font-mono text-[#0891B2] dark:text-[#22D3EE] mr-2">
                        {evt.type}
                      </span>
                      <span className="text-slate-700 dark:text-slate-300">{evt.summary}</span>
                    </div>
                    <span className="text-slate-400 tabular-nums shrink-0">
                      {new Date(evt.timestamp).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'users' && (
        <div className="rounded-xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-[#232D45] text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-medium">User</th>
                <th className="py-3 px-4 font-medium">Role</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Usage / Quota</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#1B2336]">
              {users.map((u) => (
                <tr key={u.uid}>
                  <td className="py-3 px-4">
                    <p className="font-medium text-slate-900 dark:text-slate-100">{u.displayName}</p>
                    <p className="text-slate-500 dark:text-slate-400">{u.email}</p>
                  </td>
                  <td className="py-3 px-4">{u.role}</td>
                  <td className="py-3 px-4">
                    <span className={u.status === 'active' ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-rose-500 font-medium'}>
                      {u.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {formatBytes(u.storageUsedBytes)} / {formatBytes(u.storageQuotaBytes)}
                  </td>
                  <td className="py-3 px-4 text-right space-x-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => void handleToggleCanPost(u)}
                      className={`text-xs font-medium hover:underline ${u.canPost ? 'text-emerald-600 font-semibold' : 'text-slate-500'}`}
                      title="Toggle user posting approval"
                    >
                      {u.canPost ? 'Post: Approved' : 'Post: Locked'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openQuotaModal(u)}
                      className="text-xs font-medium text-[#0891B2] dark:text-[#22D3EE] hover:underline"
                    >
                      Quota
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleSuspend(u)}
                      className="text-xs font-medium text-rose-500 hover:underline"
                    >
                      {u.status === 'active' ? 'Suspend' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'reports' && (
        <div className="rounded-xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] overflow-x-auto">
          {reports.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No content reports or support requests submitted.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#232D45] text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-medium">Target</th>
                  <th className="py-3 px-4 font-medium">Reporter</th>
                  <th className="py-3 px-4 font-medium">Reason</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1B2336]">
                {reports.map((r) => (
                  <tr key={r.id}>
                    <td className="py-3 px-4">
                      <p className="font-medium">{r.targetName}</p>
                      {r.details && <p className="text-slate-500 max-w-xs truncate">{r.details}</p>}
                    </td>
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400">{r.reporterEmail}</td>
                    <td className="py-3 px-4">{r.reason}</td>
                    <td className="py-3 px-4 font-medium">{r.status}</td>
                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openReportModal(r, 'resolved')}
                        className="text-emerald-600 dark:text-emerald-400 font-medium hover:underline"
                      >
                        Resolve
                      </button>
                      <button
                        type="button"
                        onClick={() => openReportModal(r, 'dismissed')}
                        className="text-slate-500 hover:underline"
                      >
                        Dismiss
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'audit' && (
        <div className="rounded-xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-[#232D45] text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-medium">Action</th>
                <th className="py-3 px-4 font-medium">Actor</th>
                <th className="py-3 px-4 font-medium">Summary</th>
                <th className="py-3 px-4 font-medium text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#1B2336]">
              {auditLogs.map((log) => (
                <tr key={log.id}>
                  <td className="py-3 px-4 font-mono text-[#0891B2] dark:text-[#22D3EE]">
                    {log.action}
                  </td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{log.actorEmail}</td>
                  <td className="py-3 px-4">{log.summary}</td>
                  <td className="py-3 px-4 text-right text-slate-400 tabular-nums whitespace-nowrap">
                    {log.createdAt ? log.createdAt.toDate().toLocaleString() : 'Now'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'backups' && (
        <div className="space-y-6">
          <section className="rounded-xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] p-6 space-y-4">
            <div>
              <h2 className="text-sm font-semibold">Backups & migration-ready exports</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Media binaries remain stored separately in object storage ({storageDriver}). Exports contain portable JSON schemas with ISO-8601 timestamps, stable IDs, and SHA-256 checksums without exposing share passwords or tokens.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={backupBusy}
                onClick={() => void handleCreateSnapshot()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg disabled:opacity-60"
              >
                <DatabaseBackup className="h-3.5 w-3.5" />
                <span>Create Snapshot Now</span>
              </button>
              <button
                type="button"
                disabled={backupBusy}
                onClick={() => void handleExportDatabase()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-slate-300 dark:border-[#232D45] rounded-lg hover:bg-slate-100 dark:hover:bg-[#171E30] disabled:opacity-60"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export Database JSON</span>
              </button>
              <button
                type="button"
                disabled={backupBusy}
                onClick={() => void handleExportStorage()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-slate-300 dark:border-[#232D45] rounded-lg hover:bg-slate-100 dark:hover:bg-[#171E30] disabled:opacity-60"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export Storage JSON</span>
              </button>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] overflow-x-auto">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-[#232D45]">
              <h3 className="text-xs font-semibold">Rotating server metadata snapshots (last 14 kept)</h3>
            </div>
            {snapshots.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No snapshots created yet.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#232D45] text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4 font-medium">Snapshot</th>
                    <th className="py-3 px-4 font-medium">Reason</th>
                    <th className="py-3 px-4 font-medium text-right">Objects</th>
                    <th className="py-3 px-4 font-medium text-right">Size</th>
                    <th className="py-3 px-4 font-medium">Checksum</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1B2336]">
                  {snapshots.map((snap) => (
                    <tr key={snap.fileName}>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{snap.fileName}</p>
                        <p className="text-slate-500 dark:text-slate-400 tabular-nums">
                          {new Date(snap.createdAt).toLocaleString()}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{snap.reason}</td>
                      <td className="py-3 px-4 text-right tabular-nums">{snap.objectCount}</td>
                      <td className="py-3 px-4 text-right tabular-nums">{formatBytes(snap.sizeBytes)}</td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {snap.checksumSha256 ? `${snap.checksumSha256.slice(0, 14)}…` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      )}

      {tab === 'settings' && settings && (
        <form
          onSubmit={handleSaveSettings}
          className="max-w-xl rounded-xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] p-6 space-y-5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Default user quota (GB)
              </label>
              <input
                type="number"
                step="0.5"
                min="0.5"
                value={quotaGbInput}
                onChange={(e) => setQuotaGbInput(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-[#232D45] bg-white dark:bg-[#0B0E17] px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Platform metadata ceiling (MB)
              </label>
              <input
                type="number"
                min="1"
                value={maxFileMbInput}
                onChange={(e) => setMaxFileMbInput(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-[#232D45] bg-white dark:bg-[#0B0E17] px-3 py-2 text-sm tabular-nums"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono">
                {UPLOAD_LIMITS_SUMMARY}
              </p>
            </div>
          </div>

          {(
            [
              ['allowPublicLinks', 'Allow users to create public share links'],
              ['requireScanBeforeShare', 'Require clean signature scan before sharing'],
              ['maintenanceMode', 'Enable maintenance mode banner'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={settings[key]}
                onChange={(e) => setSettings((s) => (s ? { ...s, [key]: e.target.checked } : s))}
                className="rounded border-slate-300 text-[#D96B0F]"
              />
              <span>{label}</span>
            </label>
          ))}

          <button
            type="submit"
            disabled={savingSettings}
            className="px-5 py-2.5 text-sm font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg disabled:opacity-60"
          >
            {savingSettings ? 'Saving...' : 'Save Platform Settings'}
          </button>
        </form>
      )}

      {quotaModalUser && (
        <div
          className="fixed inset-0 z-[85] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Update user quota"
        >
          <form
            onSubmit={handleConfirmQuota}
            className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] p-6 shadow-2xl space-y-4"
          >
            <div>
              <h3 className="text-base font-semibold">Set storage quota</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {quotaModalUser.displayName} ({quotaModalUser.email})
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Quota (GB)
              </label>
              <input
                type="number"
                step="0.1"
                min="0.1"
                max="1024"
                required
                value={quotaModalValue}
                onChange={(e) => setQuotaModalValue(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-[#232D45] bg-white dark:bg-[#0B0E17] px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setQuotaModalUser(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#171E30] rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingQuota}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg disabled:opacity-60"
              >
                {savingQuota ? 'Saving...' : 'Update Quota'}
              </button>
            </div>
          </form>
        </div>
      )}

      {reportModal && (
        <div
          className="fixed inset-0 z-[85] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Update content report"
        >
          <form
            onSubmit={handleConfirmReport}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] p-6 shadow-2xl space-y-4"
          >
            <div>
              <h3 className="text-base font-semibold">
                Mark report as {reportModal.status}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                Target: {reportModal.report.targetName}
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Resolution note (optional)
              </label>
              <textarea
                rows={3}
                maxLength={400}
                value={reportModalNote}
                onChange={(e) => setReportModalNote(e.target.value)}
                placeholder="Document action taken or reason for dismissal..."
                className="w-full rounded-lg border border-slate-300 dark:border-[#232D45] bg-white dark:bg-[#0B0E17] px-3 py-2 text-xs resize-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setReportModal(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#171E30] rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingReport}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg disabled:opacity-60"
              >
                {savingReport ? 'Saving...' : 'Confirm'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
