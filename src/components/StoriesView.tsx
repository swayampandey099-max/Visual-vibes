import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Film,
  Heart,
  Image as ImageIcon,
  Pause,
  Play,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { uploadFileChunked } from '../lib/apiClient';
import {
  adminCreateStory,
  adminDeleteStory,
  adminFetchMediaObjects,
  fetchStories,
  recordStoryView,
  toggleStoryLike,
} from '../lib/marketplaceClient';
import { formatBytes } from '../shared/mediaConfig';
import type { ServerMediaObjectItem, StoryItem } from '../types/models';
import { MediaGridSkeleton, StoryStripSkeleton } from './SkeletonLoaders';
import { useToast } from './ToastProvider';

interface StoriesViewProps {
  isAdmin: boolean;
  onGoToUploads?: () => void;
}

const BG_GRADIENTS: Record<string, string> = {
  sunset: 'from-amber-400 via-orange-500 to-rose-500',
  ocean: 'from-cyan-500 via-sky-500 to-blue-600',
  aurora: 'from-emerald-400 via-teal-500 to-cyan-600',
  midnight: 'from-slate-800 via-indigo-900 to-slate-950',
  plum: 'from-fuchsia-500 via-purple-600 to-indigo-700',
};

export function StoriesView({ isAdmin, onGoToUploads }: StoriesViewProps) {
  const { notify } = useToast();
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);

  // Admin Composer
  const [composerOpen, setComposerOpen] = useState(false);
  const [mediaObjects, setMediaObjects] = useState<ServerMediaObjectItem[]>([]);
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [mediaKind, setMediaKind] = useState<'image' | 'video' | 'text'>('image');
  const [fileId, setFileId] = useState('');
  const [bgStyle, setBgStyle] = useState('sunset');
  const [expiresHours, setExpiresHours] = useState(0);
  const [tags, setTags] = useState('');
  const [localFile, setLocalFile] = useState<File | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState('');
  const [uploadPct, setUploadPct] = useState(0);
  const [posting, setPosting] = useState(false);
  const storyFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!localFile) {
      setLocalPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(localFile);
    setLocalPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [localFile]);

  const loadStories = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchStories();
      setStories(list);
    } catch {
      setStories([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStories();
  }, [loadStories]);

  useEffect(() => {
    if (composerOpen && isAdmin) {
      void adminFetchMediaObjects()
        .then(setMediaObjects)
        .catch(() => setMediaObjects([]));
    }
  }, [composerOpen, isAdmin]);

  const activeStory = activeIndex !== null ? stories[activeIndex] || null : null;

  // Record view when opening a story
  useEffect(() => {
    if (!activeStory) return;
    void recordStoryView(activeStory.id);
    setProgress(0);
  }, [activeStory?.id]);

  // Auto-advance progress bar for image/text stories
  useEffect(() => {
    if (activeIndex === null || paused || !activeStory || activeStory.mediaKind === 'video') return;
    const duration = 6000;
    const step = 100;
    const timer = window.setInterval(() => {
      setProgress((prev) => {
        const next = prev + (step / duration) * 100;
        if (next >= 100) {
          if (activeIndex < stories.length - 1) {
            setActiveIndex(activeIndex + 1);
          } else {
            setActiveIndex(null);
          }
          return 0;
        }
        return next;
      });
    }, step);
    return () => window.clearInterval(timer);
  }, [activeIndex, paused, activeStory, stories.length]);

  async function handleLike(story: StoryItem) {
    try {
      const res = await toggleStoryLike(story.id);
      setStories((prev) =>
        prev.map((s) =>
          s.id === story.id ? { ...s, isLiked: res.isLiked, likesCount: res.likesCount } : s
        )
      );
    } catch (err) {
      notify('Sign in to like stories', 'info', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleCreateStory(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setPosting(true);
    setUploadPct(0);
    const controller = new AbortController();
    try {
      let resolvedFileId = mediaKind === 'text' ? undefined : fileId || undefined;
      if (mediaKind !== 'text' && localFile) {
        const uploaded = await uploadFileChunked({
          file: localFile,
          signal: controller.signal,
          onProgress: (bytes) => {
            setUploadPct(Math.round((bytes / Math.max(1, localFile.size)) * 100));
          },
        });
        resolvedFileId = uploaded.fileId;
      }
      await adminCreateStory({
        title: title.trim(),
        caption: caption.trim(),
        mediaKind,
        fileId: resolvedFileId,
        bgStyle,
        tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
        isPublished: true,
        expiresHours,
      });
      notify('Story published', 'success', title.trim());
      setComposerOpen(false);
      setTitle('');
      setCaption('');
      setFileId('');
      setLocalFile(null);
      setTags('');
      setUploadPct(0);
      await loadStories();
    } catch (err) {
      notify('Could not publish story', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setPosting(false);
      setUploadPct(0);
    }
  }

  const pickableMedia = mediaObjects.filter((m) =>
    mediaKind === 'video' ? m.mediaType === 'video' : m.mediaType === 'image'
  );

  return (
    <div className="space-y-6 clean-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Stories
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Quick visual drops, behind-the-scenes clips, and announcements.
          </p>
        </div>
        {isAdmin && (
          <div className="flex items-center gap-2.5 self-start sm:self-auto">
            {onGoToUploads && (
              <button
                type="button"
                onClick={onGoToUploads}
                className="clay-btn clay-btn-surface px-4 py-2.5 text-sm font-semibold text-slate-800"
              >
                Upload Media
              </button>
            )}
            <button
              type="button"
              onClick={() => setComposerOpen(true)}
              className="clay-btn clay-btn-amber px-4 py-2.5 text-sm font-semibold inline-flex items-center gap-2"
            >
              <Plus className="h-4 w-4" />
              Post Story
            </button>
          </div>
        )}
      </div>

      {/* Horizontal Stories Strip */}
      {loading ? (
        <StoryStripSkeleton count={6} />
      ) : stories.length > 0 && (
        <div className="flex items-center gap-4 overflow-x-auto pb-2">
          {stories.map((story, idx) => (
            <button
              key={story.id}
              type="button"
              onClick={() => {
                setActiveIndex(idx);
                setPaused(false);
              }}
              className="group flex flex-col items-center gap-2 shrink-0 w-24 text-center"
            >
              <div className="p-[3px] rounded-full bg-gradient-to-tr from-[#D96B0F] via-amber-400 to-[#0891B2] shadow-md transition-transform duration-200 group-hover:scale-105">
                <div className={`h-16 w-16 rounded-full overflow-hidden border-2 border-white flex items-center justify-center bg-gradient-to-br ${BG_GRADIENTS[story.bgStyle] || BG_GRADIENTS.sunset}`}>
                  {story.streamUrl && story.mediaKind === 'image' ? (
                    <img src={story.streamUrl} alt={story.title} className="h-full w-full object-cover" />
                  ) : story.mediaKind === 'video' ? (
                    <Film className="h-6 w-6 text-white" />
                  ) : (
                    <span className="font-display text-lg font-bold text-white uppercase">
                      {story.title.slice(0, 2)}
                    </span>
                  )}
                </div>
              </div>
              <span className="text-xs font-medium text-slate-800 line-clamp-1 w-full">
                {story.title}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Stories Grid */}
      {loading ? (
        <MediaGridSkeleton
          count={4}
          columnsClass="grid-cols-2 sm:grid-cols-3 lg:grid-cols-4"
          aspectClass="aspect-[9/14]"
          showFooterLines={false}
        />
      ) : stories.length === 0 ? (
        <div className="clay-card rounded-3xl p-14 text-center">
          <Film className="h-10 w-10 text-slate-300 mx-auto mb-3" />
          <h2 className="font-display text-lg font-semibold text-slate-800">No stories yet</h2>
          <p className="mt-1 text-sm text-slate-500">
            {isAdmin ? 'Share your first image, clip, or update above.' : 'New visual stories will show up here soon.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {stories.map((story, idx) => (
            <article
              key={story.id}
              onClick={() => {
                setActiveIndex(idx);
                setPaused(false);
              }}
              className="group relative aspect-[9/14] rounded-3xl overflow-hidden shadow-lg cursor-pointer transition-transform duration-200 hover:-translate-y-1"
            >
              {story.streamUrl && story.mediaKind === 'image' ? (
                <img
                  src={story.streamUrl}
                  alt={story.title}
                  className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                />
              ) : story.streamUrl && story.mediaKind === 'video' ? (
                <video
                  src={story.streamUrl}
                  muted
                  playsInline
                  preload="metadata"
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className={`h-full w-full bg-gradient-to-br ${BG_GRADIENTS[story.bgStyle] || BG_GRADIENTS.sunset} p-5 flex items-center justify-center text-center`}>
                  <p className="font-display text-lg font-bold text-white leading-snug drop-shadow">
                    {story.caption || story.title}
                  </p>
                </div>
              )}

              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/10 to-transparent" />

              <div className="absolute top-3 left-3 right-3 flex items-center justify-between">
                <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-1 rounded-full bg-black/40 text-white backdrop-blur-sm">
                  {story.mediaKind === 'video' ? <Film className="h-3 w-3" /> : <ImageIcon className="h-3 w-3" />}
                  {story.mediaKind === 'video' ? 'Reel' : story.mediaKind === 'image' ? 'Photo' : 'Note'}
                </span>
                {isAdmin && (
                  <button
                    type="button"
                    aria-label="Delete story"
                    onClick={async (e) => {
                      e.stopPropagation();
                      await adminDeleteStory(story.id);
                      notify('Story removed', 'info');
                      await loadStories();
                    }}
                    className="p-1.5 rounded-full bg-black/45 text-white hover:bg-rose-600 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="absolute bottom-3 left-3 right-3 text-white space-y-1.5">
                <h3 className="font-display font-bold text-sm leading-tight line-clamp-2">{story.title}</h3>
                <div className="flex items-center justify-between text-[11px] text-white/85">
                  <span className="inline-flex items-center gap-1">
                    <Eye className="h-3 w-3" /> {story.viewCount}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Heart className={`h-3 w-3 ${story.isLiked ? 'fill-rose-400 text-rose-400' : ''}`} />
                    {story.likesCount}
                  </span>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Fullscreen Interactive Story Player */}
      {activeStory && activeIndex !== null && (
        <div className="fixed inset-0 z-[80] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4">
          <div className="relative w-full max-w-md aspect-[9/16] max-h-[90vh] rounded-3xl overflow-hidden shadow-2xl bg-slate-900 flex flex-col">
            {/* Progress bars */}
            <div className="absolute top-3 inset-x-3 z-20 flex gap-1">
              {stories.map((s, i) => (
                <div key={s.id} className="h-1 flex-1 rounded-full bg-white/30 overflow-hidden">
                  <div
                    className="h-full bg-white transition-all duration-100"
                    style={{
                      width: i < activeIndex ? '100%' : i === activeIndex ? `${progress}%` : '0%',
                    }}
                  />
                </div>
              ))}
            </div>

            {/* Header controls */}
            <div className="absolute top-6 inset-x-4 z-20 flex items-center justify-between text-white">
              <div className="min-w-0 pr-2">
                <p className="font-display font-bold text-sm truncate drop-shadow">{activeStory.title}</p>
                <p className="text-[11px] text-white/75">{new Date(activeStory.createdAt).toLocaleDateString()}</p>
              </div>
              <div className="flex items-center gap-1.5">
                {activeStory.mediaKind !== 'video' && (
                  <button
                    type="button"
                    aria-label={paused ? 'Play story' : 'Pause story'}
                    onClick={() => setPaused((p) => !p)}
                    className="p-2 rounded-full bg-black/40 hover:bg-black/60"
                  >
                    {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Close story"
                  onClick={() => setActiveIndex(null)}
                  className="p-2 rounded-full bg-black/40 hover:bg-black/60"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Media stage */}
            <div className="flex-1 flex items-center justify-center">
              {activeStory.streamUrl && activeStory.mediaKind === 'image' ? (
                <img src={activeStory.streamUrl} alt={activeStory.title} className="h-full w-full object-cover" />
              ) : activeStory.streamUrl && activeStory.mediaKind === 'video' ? (
                <video
                  src={activeStory.streamUrl}
                  autoPlay
                  controls
                  playsInline
                  onEnded={() =>
                    setActiveIndex((idx) => (idx !== null && idx < stories.length - 1 ? idx + 1 : null))
                  }
                  className="h-full w-full object-contain bg-black"
                />
              ) : (
                <div className={`h-full w-full bg-gradient-to-br ${BG_GRADIENTS[activeStory.bgStyle] || BG_GRADIENTS.sunset} p-8 flex items-center justify-center text-center`}>
                  <p className="font-display text-2xl font-bold text-white leading-snug drop-shadow">
                    {activeStory.caption || activeStory.title}
                  </p>
                </div>
              )}
            </div>

            {/* Caption & Like bar */}
            <div className="absolute bottom-0 inset-x-0 z-20 p-5 bg-gradient-to-t from-black/85 via-black/45 to-transparent text-white flex items-end justify-between gap-3">
              <div className="space-y-1 min-w-0">
                {activeStory.caption && activeStory.mediaKind !== 'text' && (
                  <p className="text-sm leading-snug">{activeStory.caption}</p>
                )}
                <p className="text-xs text-white/75 inline-flex items-center gap-1.5">
                  <Eye className="h-3.5 w-3.5" /> {activeStory.viewCount} views
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleLike(activeStory)}
                className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-sm font-semibold"
              >
                <Heart className={`h-4 w-4 ${activeStory.isLiked ? 'fill-rose-400 text-rose-400' : ''}`} />
                {activeStory.likesCount}
              </button>
            </div>

            {/* Prev / Next arrows */}
            {activeIndex > 0 && (
              <button
                type="button"
                aria-label="Previous story"
                onClick={() => setActiveIndex(activeIndex - 1)}
                className="hidden sm:flex absolute left-3 top-1/2 -translate-y-1/2 z-20 p-2 rounded-full bg-black/40 text-white hover:bg-black/65"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
            )}
            {activeIndex < stories.length - 1 && (
              <button
                type="button"
                aria-label="Next story"
                onClick={() => setActiveIndex(activeIndex + 1)}
                className="hidden sm:flex absolute right-3 top-1/2 -translate-y-1/2 z-20 p-2 rounded-full bg-black/40 text-white hover:bg-black/65"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Admin Story Composer */}
      {composerOpen && (
        <div className="fixed inset-0 z-[70] bg-slate-950/55 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleCreateStory} className="clay-island rounded-3xl w-full max-w-lg p-6 space-y-4 relative max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setComposerOpen(false)}
              aria-label="Close"
              className="absolute top-4 right-4 p-2 rounded-xl hover:bg-slate-200/60 text-slate-500"
            >
              <X className="h-4 w-4" />
            </button>
            <h2 className="font-display text-xl font-bold text-slate-900">Post a Story</h2>

            <div className="grid grid-cols-3 gap-2">
              {(['image', 'video', 'text'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setMediaKind(k);
                    setFileId('');
                  }}
                  className={`py-2 rounded-xl text-xs font-semibold capitalize ${
                    mediaKind === k ? 'clay-btn clay-btn-cyan' : 'clay-btn clay-btn-surface text-slate-700'
                  }`}
                >
                  {k === 'video' ? 'Video Clip' : k === 'image' ? 'Photo' : 'Text Card'}
                </button>
              ))}
            </div>

            <label className="block space-y-1 text-xs font-medium text-slate-700">
              Title *
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Quick title"
                className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm"
              />
            </label>

            {mediaKind !== 'text' ? (
              <div className="space-y-3">
                <input
                  ref={storyFileInputRef}
                  type="file"
                  accept={mediaKind === 'video' ? 'video/*' : 'image/*'}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    if (f) {
                      setLocalFile(f);
                      setFileId('');
                    }
                    e.target.value = '';
                  }}
                />
                <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/80 p-4 text-center space-y-2">
                  {localPreviewUrl && (
                    mediaKind === 'video' ? (
                      <video src={localPreviewUrl} muted playsInline className="mx-auto max-h-36 rounded-xl object-cover" />
                    ) : (
                      <img src={localPreviewUrl} alt="Story preview" className="mx-auto max-h-36 rounded-xl object-cover" />
                    )
                  )}
                  <div className="flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => storyFileInputRef.current?.click()}
                      className="clay-btn clay-btn-surface px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {localFile ? 'Replace File' : `Upload ${mediaKind === 'video' ? 'Video' : 'Photo'}`}
                    </button>
                    {localFile && (
                      <button
                        type="button"
                        onClick={() => setLocalFile(null)}
                        className="text-xs font-medium text-rose-600 cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  {localFile && (
                    <p className="text-[11px] text-slate-500 truncate">{localFile.name} ({formatBytes(localFile.size)})</p>
                  )}
                </div>

                {!localFile && pickableMedia.length > 0 && (
                  <label className="block space-y-1 text-xs font-medium text-slate-700">
                    Or pick from Library
                    <select
                      value={fileId}
                      onChange={(e) => setFileId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm"
                    >
                      <option value="">Select a file...</option>
                      {pickableMedia.map((m) => (
                        <option key={m.fileId} value={m.fileId}>
                          {m.fileName} ({formatBytes(m.sizeBytes)})
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {posting && localFile && (
                  <div className="rounded-xl bg-cyan-50 border border-cyan-200 px-3 py-2 space-y-1">
                    <div className="flex justify-between text-xs font-medium text-cyan-900">
                      <span>Uploading {mediaKind}...</span>
                      <span className="tabular-nums">{uploadPct}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-cyan-200 overflow-hidden">
                      <div className="h-full bg-[#0891B2] transition-all duration-150" style={{ width: `${Math.max(8, uploadPct)}%` }} />
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-slate-700">Card Style</span>
                <div className="flex gap-2">
                  {Object.keys(BG_GRADIENTS).map((name) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => setBgStyle(name)}
                      className={`h-8 flex-1 rounded-xl bg-gradient-to-br ${BG_GRADIENTS[name]} ${
                        bgStyle === name ? 'ring-2 ring-slate-900 ring-offset-2' : 'opacity-75'
                      }`}
                    />
                  ))}
                </div>
              </div>
            )}

            <label className="block space-y-1 text-xs font-medium text-slate-700">
              Caption
              <textarea
                rows={3}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Add a message..."
                className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1 text-xs font-medium text-slate-700">
                Visibility Duration
                <select
                  value={expiresHours}
                  onChange={(e) => setExpiresHours(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm"
                >
                  <option value={0}>Keep Forever</option>
                  <option value={24}>24 Hours</option>
                  <option value={72}>3 Days</option>
                  <option value={168}>7 Days</option>
                </select>
              </label>
              <label className="block space-y-1 text-xs font-medium text-slate-700">
                Tags
                <input
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                  placeholder="bts, reel"
                  className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="clay-btn clay-btn-surface px-4 py-2 text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={posting}
                className="clay-btn clay-btn-amber px-5 py-2 text-sm font-semibold disabled:opacity-50"
              >
                {posting ? 'Publishing...' : 'Publish Story'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
