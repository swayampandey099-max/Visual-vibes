import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Info,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  UploadCloud,
  X,
} from 'lucide-react';
import { probeBackendHealth } from '../lib/apiClient';
import {
  ACCEPT_ATTRIBUTE,
  UPLOAD_LIMITS_SUMMARY,
  formatBytes,
  getCategoryLimitLabel,
  getFormatByExtension,
  getMaxFileSizeBytes,
} from '../shared/mediaConfig';
import type { ActiveUploadTask, FolderItem, UploadJobItem } from '../types/models';

interface UploadManagerPanelProps {
  tasks: ActiveUploadTask[];
  jobs: UploadJobItem[];
  folders: FolderItem[];
  selectedFolderId: string;
  onSelectFolderId: (id: string) => void;
  quotaBytes: number;
  usedBytes: number;
  maxFileSizeBytes: number;
  onEnqueueFiles: (files: File[]) => void;
  onPauseTask: (localId: string) => void;
  onResumeTask: (localId: string) => void;
  onCancelTask: (localId: string) => void;
  onRetryTask: (localId: string) => void;
  onClearFinished: () => void;
}

export function UploadManagerPanel({
  tasks,
  jobs,
  folders,
  selectedFolderId,
  onSelectFolderId,
  quotaBytes,
  usedBytes,
  maxFileSizeBytes,
  onEnqueueFiles,
  onPauseTask,
  onResumeTask,
  onCancelTask,
  onRetryTask,
  onClearFinished,
}: UploadManagerPanelProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [validationMsg, setValidationMsg] = useState('');
  const [backendOnline, setBackendOnline] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    probeBackendHealth().then((ok) => {
      if (active) setBackendOnline(ok);
    });
    return () => {
      active = false;
    };
  }, []);

  function validateAndSend(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setValidationMsg('');
    const accepted: File[] = [];
    const rejected: string[] = [];

    for (const file of Array.from(fileList)) {
      const fmt = getFormatByExtension(file.name, file.type);
      if (!fmt) {
        rejected.push(`${file.name} (unsupported format)`);
        continue;
      }
      if (file.size === 0) {
        rejected.push(`${file.name} (empty file)`);
        continue;
      }
      const categoryLimit = getMaxFileSizeBytes(fmt.category);
      if (file.size > categoryLimit) {
        rejected.push(
          `${file.name} (${getCategoryLimitLabel(fmt.category)} max is ${formatBytes(categoryLimit)})`
        );
        continue;
      }
      accepted.push(file);
    }

    if (rejected.length > 0) {
      setValidationMsg(`Skipped: ${rejected.join(', ')}`);
    }
    if (accepted.length > 0) {
      onEnqueueFiles(accepted);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    validateAndSend(e.dataTransfer.files);
  }

  const remainingBytes = Math.max(0, quotaBytes - usedBytes);
  const hasFinished = tasks.some((t) => t.status === 'ready' || t.status === 'failed' || t.status === 'quarantined');
  const totalQueueBytes = tasks.reduce((sum, t) => sum + t.sizeBytes, 0);
  const uploadedQueueBytes = tasks.reduce(
    (sum, t) => sum + (t.status === 'ready' ? t.sizeBytes : t.bytesUploaded),
    0
  );
  const overallPct =
    totalQueueBytes > 0 ? Math.min(100, Math.round((uploadedQueueBytes / totalQueueBytes) * 100)) : 0;

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Upload Manager
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 tabular-nums">
            {formatBytes(remainingBytes)} available
          </p>
        </div>
        <div className="flex items-center gap-3">
          <label className="text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
            Destination folder
          </label>
          <select
            value={selectedFolderId}
            onChange={(e) => onSelectFolderId(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-[#232D45] bg-white dark:bg-[#111624] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
          >
            <option value="">Library root</option>
            {folders
              .filter((f) => !f.isTrashed)
              .map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
          </select>
        </div>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`rounded-2xl border-2 border-dashed p-6 sm:p-10 text-center transition-colors ${
          dragging
            ? 'border-[#0891B2] bg-[#0891B2]/10 backdrop-blur-lg'
            : 'vv-glass border-slate-300/80 dark:border-slate-700/80'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT_ATTRIBUTE}
          className="hidden"
          onChange={(e) => {
            validateAndSend(e.target.files);
            e.target.value = '';
          }}
        />
        <UploadCloud className="h-9 w-9 text-[#0891B2] dark:text-[#22D3EE] mx-auto mb-4" />
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Drop multimedia files here
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 mb-5">
          Images, videos, audio, and PDF documents
          <span className="block mt-1 text-xs text-slate-500 dark:text-slate-400">
            {UPLOAD_LIMITS_SUMMARY}
          </span>
        </p>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="px-5 py-2.5 text-sm font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg transition-colors whitespace-nowrap"
        >
          Choose Files
        </button>
      </div>

      {!backendOnline && (
        <div className="rounded-xl border border-sky-300/60 dark:border-sky-800/60 bg-sky-50/90 dark:bg-sky-950/30 px-4 py-3 text-xs text-sky-900 dark:text-sky-200 flex items-start gap-2.5">
          <Info className="h-4 w-4 shrink-0 mt-0.5 text-[#0891B2] dark:text-[#22D3EE]" />
          <span>
            Static preview mode active: uploads are stored safely in this browser so you can preview and post to your feed right away. For cross-device streaming and public share links, open the live Workspace URL or publish the full-stack app.
          </span>
        </div>
      )}

      {validationMsg && (
        <div className="rounded-xl border border-amber-300/70 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2.5">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{validationMsg}</span>
        </div>
      )}

      {/* Active Upload Queue */}
      {tasks.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#14171F] dark:text-[#EDF0F5]">
                Current queue ({tasks.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                {formatBytes(uploadedQueueBytes)} of {formatBytes(totalQueueBytes)} ({overallPct}%)
              </p>
            </div>
            {hasFinished && (
              <button
                type="button"
                onClick={onClearFinished}
                className="text-xs font-medium text-slate-500 hover:text-[#14171F] dark:hover:text-[#EDF0F5]"
              >
                Clear finished
              </button>
            )}
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-[#171E30] overflow-hidden">
            <div
              className="h-full bg-[#0891B2] dark:bg-[#22D3EE] transition-all duration-200"
              style={{ width: `${overallPct}%` }}
            />
          </div>
          <div className="vv-glass rounded-2xl divide-y divide-slate-200/70 dark:divide-[#232D45]">
            {tasks.map((task) => (
              <div key={task.localId} className="p-4 flex items-center gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-50 truncate">
                      {task.fileName}
                    </p>
                    <span className="text-xs font-medium tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                      {task.status === 'ready'
                        ? 'Ready'
                        : task.status === 'paused'
                        ? `Paused · ${task.progress}%`
                        : task.status === 'processing'
                        ? 'Finishing...'
                        : task.status === 'failed'
                        ? 'Failed'
                        : task.status === 'quarantined'
                        ? 'Blocked'
                        : `${task.progress}%`}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-200/70 dark:bg-[#171E30] overflow-hidden">
                    <div
                      className={`h-full transition-all duration-200 ${
                        task.status === 'ready'
                          ? 'bg-emerald-500'
                          : task.status === 'paused'
                          ? 'bg-amber-500'
                          : task.status === 'failed' || task.status === 'quarantined'
                          ? 'bg-rose-500'
                          : 'bg-[#0891B2] dark:bg-[#22D3EE]'
                      }`}
                      style={{ width: `${Math.max(task.progress, task.status === 'processing' ? 100 : 3)}%` }}
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>
                      {formatBytes(task.bytesUploaded)} of {formatBytes(task.sizeBytes)}
                      {task.isDuplicate ? ' · Already in library' : ''}
                    </span>
                    {task.error && (
                      <span className="text-rose-600 dark:text-rose-400 truncate max-w-md">
                        {task.error}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {task.status === 'ready' && (
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  )}
                  {task.status === 'uploading' && (
                    <button
                      type="button"
                      onClick={() => onPauseTask(task.localId)}
                      aria-label={`Pause ${task.fileName}`}
                      title="Pause upload"
                      className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#171E30]"
                    >
                      <Pause className="h-4 w-4" />
                    </button>
                  )}
                  {task.status === 'paused' && (
                    <button
                      type="button"
                      onClick={() => onResumeTask(task.localId)}
                      aria-label={`Resume ${task.fileName}`}
                      title="Resume upload"
                      className="p-2 rounded-lg text-[#0891B2] dark:text-[#22D3EE] hover:bg-slate-100 dark:hover:bg-[#171E30]"
                    >
                      <Play className="h-4 w-4" />
                    </button>
                  )}
                  {task.status === 'failed' && (
                    <button
                      type="button"
                      onClick={() => onRetryTask(task.localId)}
                      aria-label="Retry upload"
                      title="Retry upload"
                      className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#171E30]"
                    >
                      <RotateCcw className="h-4 w-4" />
                    </button>
                  )}
                  {(task.status === 'uploading' || task.status === 'pending' || task.status === 'paused') && (
                    <button
                      type="button"
                      onClick={() => onCancelTask(task.localId)}
                      aria-label="Cancel upload"
                      title="Cancel upload"
                      className="p-2 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Persistent Upload History */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#0891B2] dark:text-[#22D3EE]" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Recent upload history
          </h2>
        </div>
        <div className="vv-glass rounded-2xl overflow-x-auto">
          {jobs.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No uploads yet. Files you add will appear here.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200/70 dark:border-[#232D45] text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-medium">File</th>
                  <th className="py-3 px-4 font-medium">Format</th>
                  <th className="py-3 px-4 font-medium text-right">Size</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-[#1B2336]">
                {jobs.slice(0, 15).map((job) => (
                  <tr key={job.id} className="hover:bg-white/50 dark:hover:bg-[#171E30]/50">
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100 max-w-[240px] truncate">
                      {job.fileName}
                      {job.errorMessage && (
                        <span className="block text-rose-500 font-normal truncate">
                          {job.errorMessage}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400 uppercase">
                      {job.mimeType.split('/').pop() || job.mimeType}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-slate-600 dark:text-slate-300">
                      {formatBytes(job.sizeBytes)}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={
                          job.status === 'ready'
                            ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                            : job.status === 'failed' || job.status === 'quarantined'
                            ? 'text-rose-600 dark:text-rose-400 font-medium'
                            : 'text-slate-600 dark:text-slate-300'
                        }
                      >
                        {job.status.charAt(0).toUpperCase() + job.status.slice(1)}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {job.createdAt ? job.createdAt.toDate().toLocaleString() : 'Just now'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
