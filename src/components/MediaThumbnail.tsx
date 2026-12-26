import { useEffect, useRef, useState } from 'react';
import { FileAudio, FileImage, FileText, FileVideo, Play } from 'lucide-react';
import { requestSignedMediaUrl } from '../lib/apiClient';
import type { MediaCategory } from '../shared/mediaConfig';

// Session-level signed URL cache so thumbnails never re-request URLs on re-renders or tab switches
interface CachedUrl {
  url: string;
  expiresAtMs: number;
}
const thumbUrlCache = new Map<string, CachedUrl>();
const inflightThumbUrls = new Map<string, Promise<string>>();

async function getCachedThumbUrl(fileId: string): Promise<string> {
  const cached = thumbUrlCache.get(fileId);
  if (cached && cached.expiresAtMs - Date.now() > 5 * 60_000) {
    return cached.url;
  }
  const existing = inflightThumbUrls.get(fileId);
  if (existing) return existing;

  const p = requestSignedMediaUrl(fileId, false, false)
    .then((res) => {
      const exp = Date.parse(res.expiresAt) || Date.now() + 45 * 60_000;
      thumbUrlCache.set(fileId, { url: res.url, expiresAtMs: exp });
      return res.url;
    })
    .finally(() => {
      inflightThumbUrls.delete(fileId);
    });
  inflightThumbUrls.set(fileId, p);
  return p;
}

interface MediaThumbnailProps {
  fileId: string;
  mediaType: MediaCategory;
  name: string;
  extension?: string;
  className?: string;
  compact?: boolean;
}

function FallbackIcon({ type, compact }: { type: MediaCategory; compact?: boolean }) {
  const cls = compact ? 'h-4 w-4' : 'h-8 w-8';
  if (type === 'image') return <FileImage className={`${cls} text-[#0891B2]`} />;
  if (type === 'video') return <FileVideo className={`${cls} text-[#D96B0F]`} />;
  if (type === 'audio') return <FileAudio className={`${cls} text-emerald-600`} />;
  return <FileText className={`${cls} text-slate-500`} />;
}

export function MediaThumbnail({
  fileId,
  mediaType,
  name,
  extension = '',
  className = '',
  compact = false,
}: MediaThumbnailProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [url, setUrl] = useState(() => thumbUrlCache.get(fileId)?.url || '');
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    setLoaded(false);
    const hit = thumbUrlCache.get(fileId);
    if (hit && hit.expiresAtMs - Date.now() > 5 * 60_000) {
      setUrl(hit.url);
    } else {
      setUrl('');
    }
  }, [fileId]);

  useEffect(() => {
    if (mediaType !== 'image' && mediaType !== 'video') return;
    const el = containerRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { rootMargin: '160px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [mediaType]);

  useEffect(() => {
    if (!visible || url || failed || (mediaType !== 'image' && mediaType !== 'video')) return;
    let active = true;
    getCachedThumbUrl(fileId)
      .then((nextUrl) => {
        if (active) setUrl(nextUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [visible, url, failed, fileId, mediaType]);

  const showPreview = (mediaType === 'image' || mediaType === 'video') && url && !failed;

  return (
    <div
      ref={containerRef}
      className={`relative overflow-hidden flex items-center justify-center bg-gradient-to-br from-slate-100 via-white/80 to-slate-200/70 ${className}`}
    >
      {showPreview && mediaType === 'image' && (
        <img
          src={url}
          alt={name}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={`h-full w-full object-cover transition-opacity duration-300 ${
            loaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}

      {showPreview && mediaType === 'video' && (
        <>
          <video
            src={`${url}#t=0.5`}
            muted
            playsInline
            preload="metadata"
            onLoadedData={() => setLoaded(true)}
            onError={() => setFailed(true)}
            className={`h-full w-full object-cover transition-opacity duration-300 ${
              loaded ? 'opacity-100' : 'opacity-0'
            }`}
          />
          {!compact && loaded && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/15"
            >
              <span className="h-9 w-9 rounded-full bg-black/55 border border-white/40 text-white flex items-center justify-center backdrop-blur-sm shadow-lg">
                <Play className="h-4 w-4 ml-0.5 fill-white" />
              </span>
            </span>
          )}
        </>
      )}

      {(!showPreview || !loaded) && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5">
          <FallbackIcon type={mediaType} compact={compact} />
          {!compact && extension && (
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              {extension.replace('.', '')}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
