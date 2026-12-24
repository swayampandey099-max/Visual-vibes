import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import {
  AlertTriangle,
  Compass,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  Search,
  Upload,
} from 'lucide-react';
import { formatBytes } from '../shared/mediaConfig';
import type {
  AuditLogItem,
  FolderItem,
  MediaFileItem,
  SharedLinkItem,
  SharingPermissionItem,
  UserProfile,
} from '../types/models';

interface DashboardOverviewProps {
  profile: UserProfile;
  files: MediaFileItem[];
  folders: FolderItem[];
  sharedLinks: SharedLinkItem[];
  outgoingShares: SharingPermissionItem[];
  auditLogs: AuditLogItem[];
  onQuickUpload: () => void;
  onOpenLibrary: () => void;
  onOpenFeed?: () => void;
  onOpenCommandPalette?: () => void;
  onPreviewFile: (file: MediaFileItem) => void;
}

const CHART_COLORS = ['#0891B2', '#D96B0F', '#22D3EE', '#F59E0B'];

export function DashboardOverview({
  profile,
  files,
  folders,
  sharedLinks,
  outgoingShares,
  auditLogs,
  onQuickUpload,
  onOpenLibrary,
  onOpenFeed,
  onOpenCommandPalette,
  onPreviewFile,
}: DashboardOverviewProps) {
  const activeFiles = files.filter((f) => !f.isTrashed);
  const activeFolders = folders.filter((f) => !f.isTrashed);
  const publiclyShared = activeFiles.filter((f) => f.isPublicShared);
  const privateFiles = activeFiles.filter((f) => !f.isPublicShared);
  const activeLinks = sharedLinks.filter((l) => !l.isRevoked);
  const recentUploads = [...activeFiles].slice(0, 5);
  const recentlyAccessed = [...activeFiles]
    .sort((a, b) => (b.lastAccessedAt?.toMillis() ?? 0) - (a.lastAccessedAt?.toMillis() ?? 0))
    .slice(0, 5);

  const usedBytes = activeFiles.reduce((acc, f) => acc + f.sizeBytes, 0);
  const quotaBytes = Math.max(1, profile.storageQuotaBytes);
  const remainingBytes = Math.max(0, quotaBytes - usedBytes);
  const usagePct = Math.min(100, Math.round((usedBytes / quotaBytes) * 100));

  const byCategory = (['image', 'video', 'audio', 'pdf'] as const).map((cat) => {
    const matching = activeFiles.filter((f) => f.mediaType === cat);
    return {
      name: cat === 'pdf' ? 'PDF' : cat.charAt(0).toUpperCase() + cat.slice(1),
      bytes: matching.reduce((s, f) => s + f.sizeBytes, 0),
      count: matching.length,
    };
  });

  const hasChartData = byCategory.some((c) => c.bytes > 0);

  function renderIcon(type: MediaFileItem['mediaType']) {
    if (type === 'image') return <FileImage className="h-4 w-4 text-[#0891B2] dark:text-[#22D3EE]" />;
    if (type === 'video') return <FileVideo className="h-4 w-4 text-[#D96B0F] dark:text-[#F59E0B]" />;
    if (type === 'audio') return <FileAudio className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />;
    return <FileText className="h-4 w-4 text-slate-500 dark:text-slate-400" />;
  }

  return (
    <div className="space-y-8">
      {/* Greeting row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Welcome back, {profile.displayName.split(' ')[0]}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Overview of your files, storage usage, and sharing activity.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {onOpenCommandPalette && (
            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium border border-[#E4E7EC] dark:border-[#232D45] bg-white dark:bg-[#111624] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#171E30] rounded-lg transition-colors whitespace-nowrap"
            >
              <Search className="h-3.5 w-3.5 text-slate-400" />
              <span>Quick search</span>
              <kbd className="hidden sm:inline font-mono text-[10px] text-slate-400 ml-1">Ctrl K</kbd>
            </button>
          )}
          {onOpenFeed && (
            <button
              type="button"
              onClick={onOpenFeed}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium border border-[#E4E7EC] dark:border-[#232D45] bg-white dark:bg-[#111624] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#171E30] rounded-lg transition-colors whitespace-nowrap"
            >
              <Compass className="h-3.5 w-3.5 text-[#0891B2] dark:text-[#22D3EE]" />
              <span>Visual Feed</span>
            </button>
          )}
          <button
            type="button"
            onClick={onQuickUpload}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg transition-colors whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Upload Media</span>
          </button>
        </div>
      </div>

      {/* Storage warning if above 80% */}
      {usagePct >= 80 && (
        <div className="rounded-xl border border-amber-300/80 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 flex items-center gap-3 text-xs text-amber-800 dark:text-amber-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span className="tabular-nums">
            Storage is {usagePct}% full ({formatBytes(remainingBytes)} remaining). Consider clearing Trash or removing unused files.
          </span>
        </div>
      )}

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total files', value: String(activeFiles.length), sub: `${privateFiles.length} private · ${publiclyShared.length} shared` },
          { label: 'Total folders', value: String(activeFolders.length), sub: 'Active directories' },
          { label: 'Active share links', value: String(activeLinks.length), sub: `${outgoingShares.filter((s) => !s.isRevoked).length} private grants` },
          { label: 'Storage used', value: formatBytes(usedBytes), sub: `${formatBytes(remainingBytes)} left · ${usagePct}%` },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-[#E4E7EC] dark:border-[#232D45] bg-white dark:bg-[#111624] p-5"
          >
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{kpi.label}</p>
            <p className="font-display text-2xl font-semibold tracking-tight text-[#14171F] dark:text-[#EDF0F5] mt-2 tabular-nums">
              {kpi.value}
            </p>
            <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
              {kpi.sub}
            </p>
          </div>
        ))}
      </div>

      {/* Storage Breakdown + Recent Uploads */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 rounded-xl border border-[#E4E7EC] dark:border-[#232D45] bg-white dark:bg-[#111624] p-6">
          <div className="flex items-start justify-between gap-2 mb-1">
            <h2 className="text-sm font-semibold text-[#14171F] dark:text-[#EDF0F5]">
              Storage consumption
            </h2>
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {usagePct}% used
            </span>
          </div>
          <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mb-4 tabular-nums">
            {formatBytes(usedBytes)} of {formatBytes(quotaBytes)} · {formatBytes(remainingBytes)} remaining
          </p>
          <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-[#171E30] overflow-hidden mb-5">
            <div
              className={`h-full transition-all ${
                usagePct > 85 ? 'bg-rose-500' : usagePct >= 75 ? 'bg-amber-500' : 'bg-[#0891B2] dark:bg-[#22D3EE]'
              }`}
              style={{ width: `${Math.max(usagePct, usedBytes > 0 ? 2 : 0)}%` }}
            />
          </div>

          {hasChartData ? (
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={byCategory.filter((c) => c.bytes > 0)}
                    dataKey="bytes"
                    nameKey="name"
                    innerRadius={45}
                    outerRadius={70}
                    paddingAngle={2}
                  >
                    {byCategory
                      .filter((c) => c.bytes > 0)
                      .map((entry, idx) => (
                        <Cell key={entry.name} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                  </Pie>
                  <Tooltip
                    formatter={(val) => formatBytes(Number(val))}
                    contentStyle={{
                      backgroundColor: '#111624',
                      border: '1px solid #232D45',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#F1F5F9',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-40 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              Upload media to see storage distribution by format.
            </div>
          )}

          <div className="grid grid-cols-2 gap-x-4 gap-y-2 mt-4 pt-4 border-t border-slate-100 dark:border-[#1B2336]">
            {byCategory.map((c, idx) => (
              <div key={c.name} className="flex items-center justify-between text-xs tabular-nums">
                <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <span
                    className="h-2 w-2 rounded-xs shrink-0"
                    style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                  />
                  {c.name}
                </span>
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  {formatBytes(c.bytes)}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recent uploads
            </h2>
            <button
              type="button"
              onClick={onOpenLibrary}
              className="text-xs font-medium text-[#0891B2] dark:text-[#22D3EE] hover:underline"
            >
              View library
            </button>
          </div>
          {recentUploads.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">
                Your multimedia library is empty.
              </p>
              <button
                type="button"
                onClick={onQuickUpload}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg"
              >
                Upload your first file
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1B2336]">
              {recentUploads.map((file) => (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => onPreviewFile(file)}
                  className="w-full py-3 flex items-center justify-between gap-4 text-left hover:bg-slate-50 dark:hover:bg-[#171E30]/50 px-2 rounded-lg transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="h-9 w-9 rounded-lg bg-slate-100 dark:bg-[#171E30] flex items-center justify-center shrink-0">
                      {renderIcon(file.mediaType)}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {file.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {file.extension.replace('.', '').toUpperCase()} · {formatBytes(file.sizeBytes)} ·{' '}
                        {file.isPublicShared ? 'Shared link' : 'Private'}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs text-slate-400 shrink-0 tabular-nums hidden sm:inline">
                    {file.createdAt ? file.createdAt.toDate().toLocaleDateString() : 'Today'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recently Accessed + Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] p-6">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-4">
            Recently accessed
          </h2>
          {recentlyAccessed.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
              Files you open will appear here for quick access.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1B2336]">
              {recentlyAccessed.map((file) => (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => onPreviewFile(file)}
                  className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:text-[#0891B2] dark:hover:text-[#22D3EE]"
                >
                  <span className="text-sm truncate">{file.name}</span>
                  <span className="text-xs text-slate-400 tabular-nums shrink-0">
                    {formatBytes(file.sizeBytes)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] p-6">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-4">
            Recent activity
          </h2>
          {auditLogs.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
              Account, upload, and sharing events are recorded here.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1B2336]">
              {auditLogs.slice(0, 5).map((log) => (
                <div key={log.id} className="py-2.5 flex items-start justify-between gap-4">
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    {log.summary}
                  </p>
                  <span className="text-xs text-slate-400 tabular-nums shrink-0">
                    {log.createdAt ? log.createdAt.toDate().toLocaleDateString() : 'Now'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
