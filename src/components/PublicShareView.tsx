import { useEffect, useState, type FormEvent } from 'react';
import { Download, Lock, Maximize2, Minus, Plus, ShieldAlert, ShieldCheck } from 'lucide-react';
import {
  fetchPublicShareMeta,
  verifyPublicSharePassword,
  type PublicSharePayload,
} from '../lib/apiClient';
import { formatBytes } from '../shared/mediaConfig';
import { BrandLogo } from './BrandLogo';
import { ProtectedMediaStage } from './ProtectedMediaStage';

interface PublicShareViewProps {
  token: string;
  onGoHome: () => void;
}

export function PublicShareView({ token, onGoHome }: PublicShareViewProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState<PublicSharePayload | null>(null);
  const [password, setPassword] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    fetchPublicShareMeta(token)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load shared file.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, refreshTick]);

  async function handleUnlock(e: FormEvent) {
    e.preventDefault();
    if (!password.trim()) return;
    setUnlocking(true);
    setError('');
    try {
      const unlocked = await verifyPublicSharePassword(token, password);
      setData(unlocked);
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Incorrect password.');
    } finally {
      setUnlocking(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B0E17] text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="h-16 px-6 lg:px-8 border-b border-slate-200 dark:border-[#232D45] flex items-center justify-between gap-4 bg-white dark:bg-[#111624]">
        <button type="button" onClick={onGoHome} className="shrink-0">
          <BrandLogo size="sm" />
        </button>
        <div className="flex items-center gap-3 min-w-0">
          {data?.fileName && (
            <span className="text-sm font-medium truncate max-w-[220px] sm:max-w-md hidden sm:inline">
              {data.fileName}
            </span>
          )}
          {data?.downloadUrl && !data.requiresPassword ? (
            <a
              href={data.downloadUrl}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download</span>
            </a>
          ) : data && !data.requiresPassword ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0891B2] dark:text-[#22D3EE] whitespace-nowrap shrink-0">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Protected View</span>
            </span>
          ) : null}
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        {loading && (
          <div className="w-full max-w-2xl vv-skeleton-pallet rounded-3xl overflow-hidden" role="status" aria-label="Loading shared item">
            <div className="w-full h-64 vv-skeleton rounded-none border-x-0 border-t-0" />
            <div className="p-5 flex items-center justify-between gap-4">
              <div className="space-y-2 flex-1">
                <div className="h-4 w-48 rounded-full vv-skeleton" />
                <div className="h-3 w-32 rounded-full vv-skeleton" />
              </div>
              <div className="h-9 w-24 rounded-full vv-skeleton" />
            </div>
          </div>
        )}

        {!loading && error && !data?.requiresPassword && (
          <div className="max-w-md w-full rounded-2xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] p-8 text-center">
            <ShieldAlert className="h-8 w-8 text-rose-500 mx-auto mb-3" />
            <h1 className="text-xl font-semibold mb-2">Link unavailable</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">{error}</p>
            <button
              type="button"
              onClick={onGoHome}
              className="px-5 py-2.5 text-sm font-medium text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg transition-colors"
            >
              Go to VISUAL VIBES
            </button>
          </div>
        )}

        {!loading && data?.requiresPassword && (
          <div className="max-w-md w-full rounded-2xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] p-8">
            <Lock className="h-7 w-7 text-[#0891B2] dark:text-[#22D3EE] mb-4" />
            <h1 className="text-xl font-semibold mb-1">Password protected file</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">
              {data.fileName} · {formatBytes(data.sizeBytes)}
            </p>
            {error && (
              <div className="mb-4 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
                {error}
              </div>
            )}
            <form onSubmit={handleUnlock} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Enter access password
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 dark:border-[#232D45] bg-white dark:bg-[#0B0E17] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
                  placeholder="Password"
                />
              </div>
              <button
                type="submit"
                disabled={unlocking}
                className="w-full py-2.5 text-sm font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg transition-colors disabled:opacity-60"
              >
                {unlocking ? 'Verifying...' : 'Unlock File'}
              </button>
            </form>
          </div>
        )}

        {!loading && data && !data.requiresPassword && data.streamUrl && (
          <div className="w-full max-w-5xl rounded-2xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-[#232D45] flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0">
                <h1 className="text-base font-semibold truncate">{data.fileName}</h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  {data.mediaType.toUpperCase()} · {formatBytes(data.sizeBytes)}
                  {data.expiresAt ? ` · Expires ${new Date(data.expiresAt).toLocaleDateString()}` : ''}
                </p>
              </div>
              {data.mediaType === 'image' && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                    aria-label="Zoom out"
                    className="p-2 rounded-lg border border-slate-200 dark:border-[#232D45] hover:bg-slate-100 dark:hover:bg-[#171E30]"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="text-xs font-medium tabular-nums w-12 text-center">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                    aria-label="Zoom in"
                    className="p-2 rounded-lg border border-slate-200 dark:border-[#232D45] hover:bg-slate-100 dark:hover:bg-[#171E30]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom(1)}
                    aria-label="Reset zoom"
                    className="p-2 rounded-lg border border-slate-200 dark:border-[#232D45] hover:bg-slate-100 dark:hover:bg-[#171E30]"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>

            <div className="bg-slate-100 dark:bg-[#0B0E17] min-h-[420px] flex items-center justify-center p-4 overflow-auto">
              <ProtectedMediaStage
                key={`${data.streamUrl}-${refreshTick}`}
                src={data.streamUrl}
                mediaType={data.mediaType}
                title={data.fileName}
                mimeType={data.mimeType}
                protectedView={data.protectedView ?? !data.allowDownload}
                watermarkLabel="VISUAL VIBES Share"
                zoom={zoom}
                enableGlobalGuards={data.protectedView ?? !data.allowDownload}
                enablePrivacyShield={data.protectedView ?? !data.allowDownload}
                onRetryStream={() => setRefreshTick((n) => n + 1)}
              />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
