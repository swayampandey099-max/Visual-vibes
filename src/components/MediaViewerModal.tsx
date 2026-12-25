import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Flag,
  Maximize2,
  Minus,
  Plus,
  Share2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { requestSignedMediaUrl } from '../lib/apiClient';
import { createReport, touchMediaFileAccess } from '../services/database';
import { formatBytes } from '../shared/mediaConfig';
import type { MediaFileItem } from '../types/models';
import { ProtectedMediaStage } from './ProtectedMediaStage';
import { useToast } from './ToastProvider';

interface MediaViewerModalProps {
  file: MediaFileItem | null;
  filesList?: MediaFileItem[];
  currentUserId: string;
  currentUserEmail: string;
  canManage?: boolean;
  onClose: () => void;
  onNavigate?: (file: MediaFileItem) => void;
  onShare?: (file: MediaFileItem) => void;
}

export function MediaViewerModal({
  file,
  filesList = [],
  currentUserId,
  currentUserEmail,
  canManage = true,
  onClose,
  onNavigate,
  onShare,
}: MediaViewerModalProps) {
  const { notify } = useToast();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [streamUrl, setStreamUrl] = useState('');
  const [allowDownload, setAllowDownload] = useState(false);
  const [ownerProtectedPreview, setOwnerProtectedPreview] = useState(false);
  const [serverProtectedView, setServerProtectedView] = useState(!canManage);
  const [refreshTick, setRefreshTick] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState('Inappropriate content');
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  const effectiveProtectedView = canManage ? ownerProtectedPreview : serverProtectedView;
  const currentIdx = file ? filesList.findIndex((f) => f.id === file.id) : -1;
  const hasPrev = currentIdx > 0;
  const hasNext = currentIdx >= 0 && currentIdx < filesList.length - 1;

  useEffect(() => {
    setOwnerProtectedPreview(false);
    setServerProtectedView(!canManage);
  }, [canManage, file?.id]);

  useEffect(() => {
    if (!file) return;
    let active = true;
    setLoading(true);
    setError('');
    setStreamUrl('');
    setZoom(1);
    setShowReport(false);

    const requestedProtected = canManage ? ownerProtectedPreview : false;
    requestSignedMediaUrl(file.id, false, requestedProtected)
      .then((res) => {
        if (!active) return;
        setStreamUrl(res.url);
        setAllowDownload(res.allowDownload);
        setServerProtectedView(Boolean(res.protectedView ?? !res.allowDownload));
        if (canManage) {
          touchMediaFileAccess(file.id).catch(() => undefined);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load media preview.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [file, canManage, ownerProtectedPreview, refreshTick]);

  useEffect(() => {
    if (!file) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (showReport) setShowReport(false);
        else onClose();
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowLeft' && hasPrev && onNavigate) {
        onNavigate(filesList[currentIdx - 1]);
      }
      if (e.key === 'ArrowRight' && hasNext && onNavigate) {
        onNavigate(filesList[currentIdx + 1]);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [file, showReport, hasPrev, hasNext, currentIdx, filesList, onNavigate, onClose]);

  if (!file) return null;

  async function handleDownload() {
    if (!file) return;
    try {
      const res = await requestSignedMediaUrl(file.id, true);
      const a = document.createElement('a');
      a.href = res.url;
      a.download = file.originalName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      notify('Download started', 'success', file.name);
    } catch (err) {
      notify('Download blocked', 'error', err instanceof Error ? err.message : 'Permission denied.');
    }
  }

  async function handleSubmitReport() {
    if (!file) return;
    setSubmittingReport(true);
    try {
      await createReport({
        reporterId: currentUserId,
        reporterEmail: currentUserEmail,
        targetType: 'file',
        targetId: file.id,
        targetName: file.name,
        reason: reportReason,
        details: reportDetails.trim() || undefined,
      });
      setShowReport(false);
      setReportDetails('');
      notify('Report submitted', 'success', 'Our moderation team will review this file.');
    } catch {
      notify('Could not submit report', 'error');
    } finally {
      setSubmittingReport(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[80] bg-slate-950/90 backdrop-blur-xs flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label={`Previewing ${file.name}`}
    >
      {/* Top toolbar */}
      <div className="h-16 px-4 sm:px-6 border-b border-slate-800 bg-[#0B0E17] flex items-center justify-between gap-4 text-slate-100 shrink-0">
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-semibold truncate">{file.name}</h2>
          <p className="text-xs text-slate-400 tabular-nums truncate">
            {file.extension.replace('.', '').toUpperCase()} · {formatBytes(file.sizeBytes)}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {file.mediaType === 'image' && (
            <div className="hidden sm:flex items-center gap-1 mr-2">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                aria-label="Zoom out"
                className="p-2 rounded-lg text-slate-300 hover:bg-slate-800"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="text-xs font-medium tabular-nums w-11 text-center text-slate-300">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                aria-label="Zoom in"
                className="p-2 rounded-lg text-slate-300 hover:bg-slate-800"
              >
                <Plus className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                aria-label="Reset zoom"
                className="p-2 rounded-lg text-slate-300 hover:bg-slate-800"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
            </div>
          )}

          {canManage && (
            <button
              type="button"
              onClick={() => setOwnerProtectedPreview((v) => !v)}
              title="Toggle protected watermarked viewer preview"
              className={`hidden md:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                ownerProtectedPreview
                  ? 'border-[#0891B2] bg-[#0891B2]/15 text-[#22D3EE]'
                  : 'border-slate-700 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{ownerProtectedPreview ? 'Protected View' : 'Owner View'}</span>
            </button>
          )}

          {canManage && onShare && (
            <button
              type="button"
              onClick={() => onShare(file)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-700 hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Share</span>
            </button>
          )}

          {allowDownload && !effectiveProtectedView && (
            <button
              type="button"
              onClick={handleDownload}
              className="clay-btn clay-btn-amber inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-xl transition-all whitespace-nowrap cursor-pointer shadow-md"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Download</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowReport((v) => !v)}
            aria-label="Report file"
            className="p-2 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition-colors"
          >
            <Flag className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close viewer"
            className="p-2 rounded-lg text-slate-300 hover:bg-slate-800 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Viewer stage */}
      <div className="relative flex-1 flex items-center justify-center p-4 sm:p-8 overflow-auto">
        {hasPrev && onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate(filesList[currentIdx - 1])}
            aria-label="Previous file"
            className="absolute left-4 top-1/2 -translate-y-1/2 z-10 p-3 rounded-full bg-[#111624]/90 border border-slate-700 text-slate-100 hover:bg-[#171E30]"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        {hasNext && onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate(filesList[currentIdx + 1])}
            aria-label="Next file"
            className="absolute right-4 top-1/2 -translate-y-1/2 z-10 p-3 rounded-full bg-[#111624]/90 border border-slate-700 text-slate-100 hover:bg-[#171E30]"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}

        {loading && (
          <div className="text-sm text-slate-300">Loading verified preview...</div>
        )}

        {!loading && error && (
          <div className="max-w-md rounded-xl border border-rose-800/70 bg-rose-950/50 p-6 text-center space-y-3">
            <p className="text-sm text-rose-200">{error}</p>
            <button
              type="button"
              onClick={() => setRefreshTick((n) => n + 1)}
              className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100"
            >
              Try again
            </button>
          </div>
        )}

        {!loading && !error && streamUrl && (
          <ProtectedMediaStage
            key={`${file.id}-${effectiveProtectedView}-${refreshTick}`}
            src={streamUrl}
            mediaType={file.mediaType}
            title={file.name}
            mimeType={file.mimeType}
            protectedView={effectiveProtectedView}
            watermarkLabel={currentUserEmail}
            zoom={zoom}
            enableGlobalGuards={effectiveProtectedView}
            enablePrivacyShield={effectiveProtectedView}
            onRetryStream={() => setRefreshTick((n) => n + 1)}
          />
        )}

        {showReport && (
          <div className="absolute top-4 right-4 z-20 w-80 rounded-xl border border-slate-700 bg-[#111624] p-4 shadow-2xl text-slate-100">
            <h3 className="text-sm font-semibold mb-3">Report this file</h3>
            <label className="block text-xs text-slate-400 mb-1">Reason</label>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#0B0E17] px-3 py-2 text-xs mb-3"
            >
              <option>Inappropriate content</option>
              <option>Copyright concern</option>
              <option>Suspicious or malicious file</option>
              <option>Privacy violation</option>
            </select>
            <label className="block text-xs text-slate-400 mb-1">Details (optional)</label>
            <textarea
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              rows={2}
              maxLength={400}
              className="w-full rounded-lg border border-slate-700 bg-[#0B0E17] px-3 py-2 text-xs mb-3 resize-none"
              placeholder="Briefly describe the issue"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowReport(false)}
                className="px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800 rounded-md"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingReport}
                onClick={handleSubmitReport}
                className="px-3 py-1.5 text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 rounded-md disabled:opacity-60"
              >
                {submittingReport ? 'Sending...' : 'Submit Report'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
