import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCw,
  ShieldCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { MediaCategory } from '../shared/mediaConfig';
import { useToast } from './ToastProvider';

interface ProtectedMediaStageProps {
  src: string;
  mediaType: MediaCategory;
  title: string;
  mimeType?: string;
  protectedView?: boolean;
  watermarkLabel?: string;
  zoom?: number;
  compact?: boolean;
  enableGlobalGuards?: boolean;
  enablePrivacyShield?: boolean;
  onDoubleTapLike?: () => void;
  onRetryStream?: () => void;
}

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2] as const;

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function ProtectedMediaStage({
  src,
  mediaType,
  title,
  mimeType,
  protectedView = true,
  watermarkLabel = 'VISUAL VIBES Protected View',
  zoom = 1,
  compact = false,
  enableGlobalGuards = false,
  enablePrivacyShield = false,
  onDoubleTapLike,
  onRetryStream,
}: ProtectedMediaStageProps) {
  const { notify } = useToast();
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  const [imageReady, setImageReady] = useState(false);
  const [imageError, setImageError] = useState('');
  const [mediaError, setMediaError] = useState('');
  const [pdfLoaded, setPdfLoaded] = useState(false);
  const [isBlurred, setIsBlurred] = useState(false);

  // Video & Audio custom controls state
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [buffering, setBuffering] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [streamNonce, setStreamNonce] = useState(0);
  const resumeAtRef = useRef(0);
  const retryCountRef = useRef(0);

  // Reset playback and error state whenever media source changes
  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setBufferedEnd(0);
    setBuffering(false);
    setPlaybackRate(1);
    setMediaError('');
    setImageError('');
    setImageReady(false);
    setPdfLoaded(false);
    setStreamNonce(0);
    resumeAtRef.current = 0;
    retryCountRef.current = 0;
  }, [src, mediaType, protectedView]);

  // Render protected images directly onto a watermarked canvas (no saveable <img src>)
  useEffect(() => {
    if (!protectedView || mediaType !== 'image' || !src) return;
    let active = true;
    const controller = new AbortController();
    setImageReady(false);
    setImageError('');

    const drawToCanvas = (img: HTMLImageElement) => {
      if (!active || !canvasRef.current) return;
      const canvas = canvasRef.current;
      const maxEdge = compact ? 1080 : 1800;
      const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const w = Math.max(1, Math.round((img.naturalWidth || 800) * scale));
      const h = Math.max(1, Math.round((img.naturalHeight || 600) * scale));
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        setImageError('Canvas rendering unavailable.');
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);

      // Subtle repeating diagonal viewer watermark
      const label = `VISUAL VIBES · ${watermarkLabel}`.slice(0, 64);
      const fontSize = Math.max(13, Math.round(Math.min(w, h) * 0.026));
      ctx.save();
      ctx.font = `600 ${fontSize}px "DM Sans", system-ui, sans-serif`;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.17)';
      ctx.strokeStyle = 'rgba(11, 14, 23, 0.18)';
      ctx.lineWidth = Math.max(1, Math.round(fontSize * 0.08));
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const angle = (-24 * Math.PI) / 180;
      const stepX = Math.max(240, Math.round(label.length * fontSize * 0.85));
      const stepY = Math.max(150, Math.round(fontSize * 5.2));

      ctx.translate(w / 2, h / 2);
      ctx.rotate(angle);
      for (let y = -h * 1.1; y <= h * 1.1; y += stepY) {
        for (let x = -w * 1.1; x <= w * 1.1; x += stepX) {
          ctx.strokeText(label, x, y);
          ctx.fillText(label, x, y);
        }
      }
      ctx.restore();
      setImageReady(true);
    };

    if (src.startsWith('blob:') || src.startsWith('data:')) {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => drawToCanvas(img);
      img.onerror = () => {
        if (active) setImageError('Could not render protected image.');
      };
      img.src = src;
      return () => {
        active = false;
      };
    }

    const loadRemote = async (attempt = 0) => {
      try {
        const res = await fetch(src, { signal: controller.signal, credentials: 'same-origin' });
        if (!res.ok) throw new Error('Protected image stream expired or unavailable.');
        const blob = await res.blob();
        if (!active) return;
        const tempUrl = URL.createObjectURL(blob);
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => {
          URL.revokeObjectURL(tempUrl);
          drawToCanvas(img);
        };
        img.onerror = () => {
          URL.revokeObjectURL(tempUrl);
          if (active) setImageError('Could not render protected image.');
        };
        img.src = tempUrl;
      } catch (err) {
        if (!active || (err as { name?: string })?.name === 'AbortError') return;
        if (attempt < 1) {
          await new Promise((r) => setTimeout(r, 350));
          if (active) void loadRemote(attempt + 1);
          return;
        }
        setImageError(err instanceof Error ? err.message : 'Unable to load image.');
      }
    };

    void loadRemote(0);

    return () => {
      active = false;
      controller.abort();
    };
  }, [src, mediaType, protectedView, watermarkLabel, compact]);

  // Global keyboard shortcut guards (save / print / view-source)
  useEffect(() => {
    if (!protectedView || !enableGlobalGuards) return;
    function onKeyDown(e: KeyboardEvent) {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && (key === 's' || key === 'p' || key === 'u')) {
        e.preventDefault();
        notify('Save, print, and source shortcuts are disabled for protected media.', 'info');
      }
      if (mod && e.shiftKey && key === 's') {
        e.preventDefault();
        notify('Protected media cannot be saved directly.', 'info');
      }
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [protectedView, enableGlobalGuards, notify]);

  // YouTube-style playback shortcuts when viewer stage is open (!compact)
  useEffect(() => {
    if (compact || (mediaType !== 'video' && mediaType !== 'audio')) return;
    function onMediaShortcut(e: KeyboardEvent) {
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
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const el = mediaType === 'video' ? videoRef.current : audioRef.current;
      if (!el) return;

      const key = e.key.toLowerCase();
      if (key === ' ' || key === 'k') {
        e.preventDefault();
        togglePlayback(el);
      } else if (key === 'j') {
        e.preventDefault();
        handleSeek(el, Math.max(0, el.currentTime - 10));
      } else if (key === 'l') {
        e.preventDefault();
        handleSeek(el, Math.min(el.duration || el.currentTime + 10, el.currentTime + 10));
      } else if (key === 'm') {
        e.preventDefault();
        handleMuteToggle(el);
      } else if (key === 'f' && mediaType === 'video') {
        e.preventDefault();
        handleToggleFullscreen();
      }
    }
    window.addEventListener('keydown', onMediaShortcut);
    return () => window.removeEventListener('keydown', onMediaShortcut);
  });

  // Privacy shield on tab switch / window unfocus
  useEffect(() => {
    if (!protectedView || !enablePrivacyShield) return;
    const updateBlur = () => setIsBlurred(document.hidden || !document.hasFocus());
    window.addEventListener('blur', updateBlur);
    window.addEventListener('focus', updateBlur);
    document.addEventListener('visibilitychange', updateBlur);
    return () => {
      window.removeEventListener('blur', updateBlur);
      window.removeEventListener('focus', updateBlur);
      document.removeEventListener('visibilitychange', updateBlur);
    };
  }, [protectedView, enablePrivacyShield]);

  // Sync fullscreen state
  useEffect(() => {
    function onFsChange() {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  function blockContextAndDrag(e: React.MouseEvent | React.DragEvent) {
    if (!protectedView) return;
    e.preventDefault();
  }

  function togglePlayback(el: HTMLMediaElement | null) {
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => undefined);
    } else {
      el.pause();
    }
  }

  function handleSeek(el: HTMLMediaElement | null, val: number) {
    if (!el || !Number.isFinite(val)) return;
    el.currentTime = val;
    setCurrentTime(val);
  }

  function handleMuteToggle(el: HTMLMediaElement | null) {
    if (!el) return;
    const next = !muted;
    el.muted = next;
    setMuted(next);
  }

  function handleVolumeChange(el: HTMLMediaElement | null, val: number) {
    if (!el) return;
    el.volume = val;
    el.muted = val === 0;
    setVolume(val);
    setMuted(val === 0);
  }

  function handleCycleSpeed(el: HTMLMediaElement | null) {
    const idx = PLAYBACK_RATES.indexOf(playbackRate as (typeof PLAYBACK_RATES)[number]);
    const nextRate = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
    setPlaybackRate(nextRate);
    if (el) {
      el.playbackRate = nextRate;
    }
  }

  function handleToggleFullscreen() {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
      return;
    }
    if (stageRef.current?.requestFullscreen) {
      stageRef.current.requestFullscreen().catch(() => {
        const video = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
        video?.webkitEnterFullscreen?.();
      });
      return;
    }
    const video = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    video?.webkitEnterFullscreen?.();
  }

  const protectedHandlers = {
    onContextMenu: blockContextAndDrag,
    onDragStart: blockContextAndDrag,
  };

  return (
    <div
      ref={stageRef}
      {...protectedHandlers}
      className={`vv-protected-stage relative w-full flex items-center justify-center overflow-hidden ${
        compact ? 'bg-[#0B0E17]' : ''
      }`}
    >
      {/* Privacy blur overlay when window loses focus */}
      {isBlurred && enablePrivacyShield && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#0B0E17]/85 backdrop-blur-xl text-slate-200 px-6 text-center">
          <ShieldCheck className="h-7 w-7 text-[#22D3EE] mb-2" />
          <p className="text-sm font-semibold">Protected preview paused</p>
          <p className="text-xs text-slate-400 mt-1">Return to this window to continue viewing.</p>
        </div>
      )}

      {/* IMAGE */}
      {mediaType === 'image' && protectedView && (
        <div
          className="relative flex items-center justify-center w-full"
          onDoubleClick={onDoubleTapLike}
        >
          {!imageReady && !imageError && (
            <div
              className={`w-full ${
                compact ? 'aspect-[4/3]' : 'h-[58vh] max-w-3xl'
              } rounded-lg bg-slate-200/40 dark:bg-[#171E30] animate-pulse`}
            />
          )}
          {imageError && (
            <div className="py-16 px-6 text-center space-y-3">
              <p className="text-xs text-rose-300">{imageError}</p>
              {onRetryStream && (
                <button
                  type="button"
                  onClick={onRetryStream}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900/80 text-xs font-medium text-slate-200 hover:bg-slate-800"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  <span>Reload preview</span>
                </button>
              )}
            </div>
          )}
          <canvas
            ref={canvasRef}
            aria-label={title}
            style={{
              transform: `scale(${zoom})`,
              transformOrigin: 'center center',
            }}
            className={`vv-protected-media ${
              compact ? 'w-full max-h-[540px]' : 'max-h-[76vh] max-w-full'
            } object-contain transition-transform duration-150 ${imageReady ? 'block' : 'hidden'}`}
          />
        </div>
      )}

      {mediaType === 'image' && !protectedView && (
        imageError ? (
          <div className="py-16 px-6 text-center space-y-3">
            <p className="text-xs text-rose-300">{imageError}</p>
            {onRetryStream && (
              <button
                type="button"
                onClick={onRetryStream}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900/80 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                <RotateCw className="h-3.5 w-3.5" />
                <span>Reload image</span>
              </button>
            )}
          </div>
        ) : (
          <img
            src={src}
            alt={title}
            referrerPolicy="no-referrer"
            onDoubleClick={onDoubleTapLike}
            onError={() => setImageError('Could not load image preview.')}
            style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
            className={`${
              compact ? 'w-full max-h-[540px]' : 'max-h-[78vh] w-auto'
            } object-contain rounded-lg transition-transform duration-150`}
          />
        )
      )}

      {/* VIDEO — Custom no-download player with drifting watermark */}
      {mediaType === 'video' && (
        <div
          className={`relative w-full ${
            compact ? 'max-h-[540px]' : 'max-w-5xl max-h-[78vh]'
          } bg-black rounded-lg overflow-hidden`}
        >
          {mediaError ? (
            <div className="py-20 px-6 flex flex-col items-center justify-center text-center bg-[#0B0E17] text-slate-200">
              <AlertTriangle className="h-7 w-7 text-amber-400 mb-2.5" />
              <p className="text-sm font-medium">{mediaError}</p>
              <p className="text-xs text-slate-400 mt-1">
                {onRetryStream ? 'Refresh the signed stream to continue watching.' : 'Check your connection and try again.'}
              </p>
              {onRetryStream && (
                <button
                  type="button"
                  onClick={onRetryStream}
                  className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D96B0F] hover:bg-[#BE5B09] text-xs font-semibold text-white transition-colors"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  <span>Refresh stream</span>
                </button>
              )}
            </div>
          ) : (
            <video
              key={`${src}#${streamNonce}`}
              ref={videoRef}
              src={src}
              playsInline
              preload={compact ? 'metadata' : 'auto'}
              controls={!protectedView}
              controlsList="nodownload noremoteplayback"
              disablePictureInPicture={protectedView}
              disableRemotePlayback={protectedView}
              onPlay={() => {
                setPlaying(true);
                setBuffering(false);
              }}
              onPlaying={() => setBuffering(false)}
              onCanPlay={() => setBuffering(false)}
              onWaiting={() => setBuffering(true)}
              onStalled={() => setBuffering(true)}
              onPause={() => setPlaying(false)}
              onProgress={(e) => {
                const v = e.currentTarget;
                if (v.buffered.length > 0) {
                  setBufferedEnd(v.buffered.end(v.buffered.length - 1));
                }
              }}
              onTimeUpdate={(e) => {
                setCurrentTime(e.currentTarget.currentTime);
                resumeAtRef.current = e.currentTarget.currentTime;
              }}
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                setDuration(v.duration);
                v.volume = volume;
                v.playbackRate = playbackRate;
                if (resumeAtRef.current > 0.5 && resumeAtRef.current < (v.duration || Infinity)) {
                  v.currentTime = resumeAtRef.current;
                  v.play().catch(() => undefined);
                }
              }}
              onError={() => {
                setBuffering(false);
                // Automatically reconnect and resume from exact timestamp on transient stream fluctuations
                if (retryCountRef.current < 2 && src && !src.startsWith('blob:')) {
                  retryCountRef.current += 1;
                  window.setTimeout(() => {
                    setStreamNonce((n) => n + 1);
                  }, 500 * retryCountRef.current);
                  return;
                }
                setPlaying(false);
                setMediaError('Video stream interrupted or expired.');
              }}
              onEnded={() => {
                setPlaying(false);
                setBuffering(false);
              }}
              className={`vv-protected-media w-full ${
                compact ? 'max-h-[500px]' : 'max-h-[72vh]'
              } bg-black`}
            />
          )}

          {buffering && !mediaError && (
            <div className="pointer-events-none absolute inset-0 bottom-12 z-10 flex items-center justify-center">
              <div className="px-3.5 py-2 rounded-full bg-black/55 border border-white/20 backdrop-blur-md text-xs font-medium text-white flex items-center gap-2">
                <RotateCw className="h-3.5 w-3.5 animate-spin text-[#22D3EE]" />
                <span>Buffering…</span>
              </div>
            </div>
          )}

          {protectedView && !mediaError && (
            <>
              {/* Transparent click shield preventing native context save */}
              <button
                type="button"
                aria-label={playing ? 'Pause video' : 'Play video'}
                onClick={() => togglePlayback(videoRef.current)}
                onDoubleClick={() => {
                  if (onDoubleTapLike) onDoubleTapLike();
                  else handleToggleFullscreen();
                }}
                className="absolute inset-0 bottom-12 z-10 cursor-pointer flex items-center justify-center bg-transparent"
              >
                {!playing && (
                  <span className="h-14 w-14 rounded-full bg-black/55 border border-white/25 text-white flex items-center justify-center backdrop-blur-xs">
                    <Play className="h-6 w-6 ml-0.5 fill-white" />
                  </span>
                )}
              </button>

              {/* Subtle drifting watermark overlay */}
              <div className="pointer-events-none absolute top-1/4 left-1/4 z-10 vv-watermark-drift opacity-25 text-[11px] font-semibold tracking-wider text-white drop-shadow whitespace-nowrap select-none">
                VISUAL VIBES · {watermarkLabel.slice(0, 42)}
              </div>

              {/* Custom toolbar (no download control) */}
              <div className="relative z-20 px-3 py-2 bg-[#0B0E17]/95 border-t border-slate-800 flex items-center gap-2 sm:gap-3 text-slate-100">
                <button
                  type="button"
                  onClick={() => togglePlayback(videoRef.current)}
                  aria-label={playing ? 'Pause' : 'Play'}
                  className="p-1.5 rounded hover:bg-slate-800 shrink-0"
                >
                  {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                </button>

                <span className="font-mono text-[11px] tabular-nums text-slate-300 shrink-0">
                  {formatDuration(currentTime)}
                </span>

                <div className="relative flex-1 h-2 flex items-center">
                  <div className="w-full h-1 rounded-full bg-white/15 overflow-hidden">
                    <div
                      className="h-full bg-white/35 transition-all duration-300"
                      style={{
                        width: `${duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0}%`,
                      }}
                    />
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={duration || 1}
                    step={0.1}
                    value={Math.min(currentTime, duration || 1)}
                    onChange={(e) => handleSeek(videoRef.current, Number(e.target.value))}
                    aria-label="Seek video"
                    className="absolute inset-0 w-full h-full opacity-90 accent-[#D96B0F] cursor-pointer bg-transparent"
                  />
                </div>

                <span className="font-mono text-[11px] tabular-nums text-slate-400 shrink-0">
                  {formatDuration(duration)}
                </span>

                <button
                  type="button"
                  onClick={() => handleCycleSpeed(videoRef.current)}
                  aria-label={`Playback speed ${playbackRate}x`}
                  className="px-2 py-1 rounded hover:bg-slate-800 font-mono text-[11px] text-slate-300 shrink-0"
                >
                  {playbackRate}x
                </button>

                <button
                  type="button"
                  onClick={() => handleMuteToggle(videoRef.current)}
                  aria-label={muted ? 'Unmute' : 'Mute'}
                  className="p-1.5 rounded hover:bg-slate-800 shrink-0"
                >
                  {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>

                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => handleVolumeChange(videoRef.current, Number(e.target.value))}
                  aria-label="Volume"
                  className="hidden sm:block w-16 h-1 accent-[#22D3EE] cursor-pointer"
                />

                <button
                  type="button"
                  onClick={handleToggleFullscreen}
                  aria-label="Toggle fullscreen"
                  className="p-1.5 rounded hover:bg-slate-800 shrink-0"
                >
                  {isFullscreen ? (
                    <Minimize2 className="h-4 w-4" />
                  ) : (
                    <Maximize2 className="h-4 w-4" />
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* AUDIO — Custom protected player (no native download menu) */}
      {mediaType === 'audio' && (
        <div
          className={`w-full ${
            compact ? 'p-5' : 'max-w-xl p-8 rounded-2xl border border-slate-700'
          } bg-[#111624] text-slate-100`}
        >
          <audio
            ref={audioRef}
            src={src}
            preload="metadata"
            controlsList="nodownload"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => {
              setDuration(e.currentTarget.duration);
              e.currentTarget.volume = volume;
              e.currentTarget.playbackRate = playbackRate;
            }}
            onError={() => {
              setPlaying(false);
              setMediaError('Audio stream interrupted or expired.');
            }}
            onEnded={() => setPlaying(false)}
            className="hidden"
          />

          <div className="flex items-center justify-between gap-4 mb-5">
            <div className="min-w-0">
              <p className="text-sm font-semibold truncate">{title}</p>
              <p className="text-xs text-slate-400 mt-0.5 truncate">
                {mimeType || 'Protected audio stream'}
              </p>
            </div>
            <div className="flex items-end gap-0.5 h-6 shrink-0" aria-hidden="true">
              {[0.4, 0.9, 0.6, 1, 0.5, 0.8].map((h, i) => (
                <span
                  key={i}
                  className={`w-1 rounded-full bg-[#22D3EE] transition-all duration-300 ${
                    playing ? 'opacity-90' : 'opacity-30'
                  }`}
                  style={{ height: `${playing ? Math.round(h * 24) : 6}px` }}
                />
              ))}
            </div>
          </div>

          {mediaError ? (
            <div className="py-4 flex items-center justify-between gap-3 text-xs text-rose-300">
              <span>{mediaError}</span>
              {onRetryStream && (
                <button
                  type="button"
                  onClick={onRetryStream}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800 shrink-0"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  <span>Retry</span>
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => togglePlayback(audioRef.current)}
                aria-label={playing ? 'Pause audio' : 'Play audio'}
                className="h-10 w-10 rounded-full bg-[#D96B0F] hover:bg-[#BE5B09] text-white flex items-center justify-center shrink-0 transition-colors"
              >
                {playing ? (
                  <Pause className="h-4 w-4" />
                ) : (
                  <Play className="h-4 w-4 ml-0.5 fill-white" />
                )}
              </button>

              <span className="font-mono text-[11px] tabular-nums text-slate-300 shrink-0">
                {formatDuration(currentTime)}
              </span>

              <input
                type="range"
                min={0}
                max={duration || 1}
                step={0.1}
                value={Math.min(currentTime, duration || 1)}
                onChange={(e) => handleSeek(audioRef.current, Number(e.target.value))}
                aria-label="Seek audio"
                className="flex-1 h-1 accent-[#D96B0F] cursor-pointer"
              />

              <span className="font-mono text-[11px] tabular-nums text-slate-400 shrink-0">
                {formatDuration(duration)}
              </span>

              <button
                type="button"
                onClick={() => handleCycleSpeed(audioRef.current)}
                aria-label={`Playback speed ${playbackRate}x`}
                className="px-2 py-1 rounded hover:bg-slate-800 font-mono text-[11px] text-slate-300 shrink-0"
              >
                {playbackRate}x
              </button>

              <button
                type="button"
                onClick={() => handleMuteToggle(audioRef.current)}
                aria-label={muted ? 'Unmute' : 'Mute'}
                className="p-1.5 rounded hover:bg-slate-800 shrink-0"
              >
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
            </div>
          )}
        </div>
      )}

      {/* PDF — Hidden toolbar & print shield */}
      {mediaType === 'pdf' && (
        <div className={`relative w-full ${compact ? 'h-[420px]' : 'max-w-5xl h-[80vh]'}`}>
          {!pdfLoaded && (
            <div className="absolute inset-0 rounded-lg bg-slate-200/40 dark:bg-[#171E30] animate-pulse pointer-events-none" />
          )}
          <iframe
            src={
              protectedView
                ? `${src}${src.includes('#') ? '&' : '#'}toolbar=0&navpanes=0&scrollbar=0`
                : src
            }
            title={title}
            onLoad={() => setPdfLoaded(true)}
            className="vv-protected-media w-full h-full rounded-lg bg-white border border-slate-700"
          />
          {protectedView && (
            <div className="pointer-events-none absolute bottom-3 right-3 px-2.5 py-1 rounded bg-[#0B0E17]/80 text-[11px] font-medium text-slate-200 backdrop-blur-xs">
              View-only · Downloads disabled
            </div>
          )}
        </div>
      )}
    </div>
  );
}
