import { useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Minimize2,
  Pause,
  Play,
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
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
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
}: ProtectedMediaStageProps) {
  const { notify } = useToast();
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  const [imageReady, setImageReady] = useState(false);
  const [imageError, setImageError] = useState('');
  const [isBlurred, setIsBlurred] = useState(false);

  // Video & Audio custom controls state
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Render protected images directly onto a watermarked canvas (no saveable <img src>)
  useEffect(() => {
    if (!protectedView || mediaType !== 'image' || !src) return;
    let active = true;
    const controller = new AbortController();
    setImageReady(false);
    setImageError('');

    fetch(src, { signal: controller.signal, credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error('Protected image stream expired or unavailable.');
        return res.blob();
      })
      .then((blob) => {
        if (!active) return;
        const tempUrl = URL.createObjectURL(blob);
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => {
          URL.revokeObjectURL(tempUrl);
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
        img.onerror = () => {
          URL.revokeObjectURL(tempUrl);
          if (active) setImageError('Could not render protected image.');
        };
        img.src = tempUrl;
      })
      .catch((err) => {
        if (!active || err?.name === 'AbortError') return;
        setImageError(err instanceof Error ? err.message : 'Unable to load image.');
      });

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

  function handleToggleFullscreen() {
    if (!stageRef.current) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    } else {
      stageRef.current.requestFullscreen().catch(() => undefined);
    }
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
            <div className="py-16 px-6 text-center text-xs text-rose-300">{imageError}</div>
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
        <img
          src={src}
          alt={title}
          referrerPolicy="no-referrer"
          onDoubleClick={onDoubleTapLike}
          style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
          className={`${
            compact ? 'w-full max-h-[540px]' : 'max-h-[78vh] w-auto'
          } object-contain rounded-lg transition-transform duration-150`}
        />
      )}

      {/* VIDEO — Custom no-download player with drifting watermark */}
      {mediaType === 'video' && (
        <div
          className={`relative w-full ${
            compact ? 'max-h-[540px]' : 'max-w-5xl max-h-[78vh]'
          } bg-black rounded-lg overflow-hidden`}
        >
          <video
            ref={videoRef}
            src={src}
            playsInline
            preload="metadata"
            controls={!protectedView}
            controlsList="nodownload noplaybackrate noremoteplayback"
            disablePictureInPicture={protectedView}
            disableRemotePlayback={protectedView}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
            onEnded={() => setPlaying(false)}
            className={`vv-protected-media w-full ${
              compact ? 'max-h-[500px]' : 'max-h-[72vh]'
            } bg-black`}
          />

          {protectedView && (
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
              <div className="relative z-20 px-3 py-2 bg-[#0B0E17]/95 border-t border-slate-800 flex items-center gap-3 text-slate-100">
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

                <input
                  type="range"
                  min={0}
                  max={duration || 1}
                  step={0.1}
                  value={Math.min(currentTime, duration || 1)}
                  onChange={(e) => handleSeek(videoRef.current, Number(e.target.value))}
                  aria-label="Seek video"
                  className="flex-1 h-1 accent-[#D96B0F] cursor-pointer"
                />

                <span className="font-mono text-[11px] tabular-nums text-slate-400 shrink-0">
                  {formatDuration(duration)}
                </span>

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
            onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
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

          <div className="flex items-center gap-3">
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
              onClick={() => handleMuteToggle(audioRef.current)}
              aria-label={muted ? 'Unmute' : 'Mute'}
              className="p-1.5 rounded hover:bg-slate-800 shrink-0"
            >
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
          </div>
        </div>
      )}

      {/* PDF — Hidden toolbar & print shield */}
      {mediaType === 'pdf' && (
        <div className={`relative w-full ${compact ? 'h-[420px]' : 'max-w-5xl h-[80vh]'}`}>
          <iframe
            src={
              protectedView
                ? `${src}${src.includes('#') ? '&' : '#'}toolbar=0&navpanes=0&scrollbar=0`
                : src
            }
            title={title}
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
