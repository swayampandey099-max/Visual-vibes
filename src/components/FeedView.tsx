import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bookmark,
  Compass,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  Flag,
  Heart,
  LayoutGrid,
  Maximize2,
  MessageCircle,
  Play,
  Plus,
  RotateCw,
  Rows3,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteServerFeedPost,
  publishToServerFeed,
  requestFeedStreamUrl,
  uploadFileChunked,
} from '../lib/apiClient';
import {
  addPostComment,
  adjustUserStorageUsed,
  createAuditLog,
  createFeedPost,
  createReport,
  deleteFeedPostDoc,
  deletePostComment,
  getPostLikeState,
  getPostSavedState,
  getReadableErrorMessage,
  listFeedPosts,
  listPostComments,
  makeSafeId,
  recordUploadJob,
  saveUploadedMediaFile,
  togglePostLike,
  togglePostSave,
} from '../services/database';
import { ACCEPT_ATTRIBUTE, formatBytes, type MediaCategory } from '../shared/mediaConfig';
import type {
  FeedCommentItem,
  FeedPostItem,
  MediaFileItem,
  PublicProfileItem,
  UserProfile,
} from '../types/models';
import { MediaThumbnail } from './MediaThumbnail';
import { ProtectedMediaStage } from './ProtectedMediaStage';
import { useToast } from './ToastProvider';
import { SlidingTabs } from './SlidingTabs';

interface FeedViewProps {
  profile: UserProfile;
  isAdmin: boolean;
  userFiles: MediaFileItem[];
  preselectedFileId?: string | null;
  onClearPreselectedFile?: () => void;
  onOpenLibrary: () => void;
  onMessageCreator?: (creator: PublicProfileItem) => void;
  onViewProfile?: (creator: PublicProfileItem) => void;
  onWorkspaceRefresh?: () => Promise<void> | void;
}

interface PostEngagementState {
  likeCount: number;
  liked: boolean;
  saved: boolean;
  comments: FeedCommentItem[];
  commentsLoaded: boolean;
}

type FeedFilterTab = 'all' | MediaCategory | 'saved';

function relativeTime(ms?: number): string {
  if (!ms) return 'Just now';
  const diff = Math.max(0, Date.now() - ms);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function MediaBadgeIcon({ type }: { type: FeedPostItem['mediaType'] }) {
  if (type === 'image') return <FileImage className="h-7 w-7 text-[#22D3EE]" />;
  if (type === 'video') return <FileVideo className="h-7 w-7 text-[#F59E0B]" />;
  if (type === 'audio') return <FileAudio className="h-7 w-7 text-emerald-400" />;
  return <FileText className="h-7 w-7 text-slate-300" />;
}

function ExploreGridTile({
  post,
  engagement,
  onSelect,
}: {
  post: FeedPostItem;
  engagement: PostEngagementState;
  onSelect: () => void;
}) {
  const tileRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const [canvasReady, setCanvasReady] = useState(false);

  useEffect(() => {
    const el = tileRef.current;
    if (!el || (post.mediaType !== 'image' && post.mediaType !== 'video')) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '120px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [post.mediaType]);

  useEffect(() => {
    if (!visible || previewUrl) return;
    let active = true;
    requestFeedStreamUrl(post.id, post.fileId)
      .then((res) => {
        if (active) setPreviewUrl(res.url);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [visible, previewUrl, post.id, post.fileId]);

  useEffect(() => {
    if (post.mediaType !== 'image' || !previewUrl) return;
    let active = true;
    const controller = new AbortController();

    const drawTile = (img: HTMLImageElement) => {
      if (!active || !canvasRef.current) return;
      const canvas = canvasRef.current;
      const size = 480;
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const scale = Math.max(size / (img.naturalWidth || size), size / (img.naturalHeight || size));
      const dw = (img.naturalWidth || size) * scale;
      const dh = (img.naturalHeight || size) * scale;
      ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
      setCanvasReady(true);
    };

    if (previewUrl.startsWith('blob:') || previewUrl.startsWith('data:')) {
      const img = new Image();
      img.onload = () => drawTile(img);
      img.src = previewUrl;
      return () => {
        active = false;
      };
    }

    fetch(previewUrl, { signal: controller.signal, credentials: 'same-origin' })
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error('Preview failed'))))
      .then((blob) => {
        if (!active) return;
        const tempUrl = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
          URL.revokeObjectURL(tempUrl);
          drawTile(img);
        };
        img.onerror = () => URL.revokeObjectURL(tempUrl);
        img.src = tempUrl;
      })
      .catch(() => undefined);

    return () => {
      active = false;
      controller.abort();
    };
  }, [previewUrl, post.mediaType]);

  return (
    <button
      ref={tileRef}
      type="button"
      onClick={onSelect}
      onContextMenu={(e) => e.preventDefault()}
      className="group relative aspect-square rounded-2xl clay-card border border-white/60 bg-[#111624] overflow-hidden text-left hover:scale-[1.02] transition-all duration-300 shadow-md hover:shadow-xl cursor-pointer"
    >
      {post.mediaType === 'image' ? (
        <>
          <canvas
            ref={canvasRef}
            aria-label={post.caption || post.fileName}
            className={`vv-protected-media absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-105 ${
              canvasReady ? 'block' : 'hidden'
            }`}
          />
          {!canvasReady && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-5 bg-gradient-to-br from-[#131A2C] to-[#0B0E17]">
              <MediaBadgeIcon type={post.mediaType} />
            </div>
          )}
        </>
      ) : previewUrl && post.mediaType === 'video' ? (
        <video
          src={previewUrl.startsWith('blob:') ? previewUrl : `${previewUrl}#t=0.5`}
          muted
          playsInline
          preload="metadata"
          controlsList="nodownload"
          onContextMenu={(e) => e.preventDefault()}
          className="vv-protected-media absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-5 bg-gradient-to-br from-[#131A2C] to-[#0B0E17]">
          <MediaBadgeIcon type={post.mediaType} />
        </div>
      )}

      {post.mediaType === 'video' && (
        <span className="absolute top-3 right-3 z-10 h-8 w-8 rounded-full bg-black/60 border border-white/20 text-white flex items-center justify-center backdrop-blur-xs">
          <Play className="h-3.5 w-3.5 fill-white ml-0.5" />
        </span>
      )}

      <div className="absolute inset-x-0 bottom-0 z-10 p-4 bg-gradient-to-t from-black/90 via-black/60 to-transparent">
        <p className="text-sm font-semibold text-white line-clamp-1">
          {post.caption || post.fileName}
        </p>
        <div className="mt-1 flex items-center justify-between gap-2 text-xs text-slate-300">
          <span className="truncate">{post.ownerDisplayName}</span>
          <span className="inline-flex items-center gap-3 shrink-0 tabular-nums">
            <span className="inline-flex items-center gap-1">
              <Heart className={`h-3.5 w-3.5 ${engagement.liked ? 'fill-rose-500 text-rose-500' : ''}`} />
              {engagement.likeCount}
            </span>
            <span className="inline-flex items-center gap-1">
              <MessageCircle className="h-3.5 w-3.5" />
              {engagement.comments.length}
            </span>
          </span>
        </div>
      </div>
    </button>
  );
}

function FeedCard({
  post,
  currentUser,
  isAdmin,
  engagement,
  isTheater = false,
  onToggleLike,
  onToggleSave,
  onLoadComments,
  onAddComment,
  onDeleteComment,
  onDeletePost,
  onReportPost,
  onSelectTag,
  onOpenTheater,
  onMessageCreator,
  onViewProfile,
}: {
  post: FeedPostItem;
  currentUser: UserProfile;
  isAdmin: boolean;
  engagement: PostEngagementState;
  isTheater?: boolean;
  onToggleLike: (post: FeedPostItem) => void;
  onToggleSave: (post: FeedPostItem) => void;
  onLoadComments: (postId: string) => void;
  onAddComment: (postId: string, body: string) => Promise<void>;
  onDeleteComment: (postId: string, commentId: string) => Promise<void>;
  onDeletePost: (post: FeedPostItem) => void;
  onReportPost: (post: FeedPostItem) => void;
  onSelectTag?: (tag: string) => void;
  onOpenTheater?: (post: FeedPostItem) => void;
  onMessageCreator?: (creator: PublicProfileItem) => void;
  onViewProfile?: (creator: PublicProfileItem) => void;
}) {
  const [streamUrl, setStreamUrl] = useState('');
  const [streamError, setStreamError] = useState('');
  const [streamTick, setStreamTick] = useState(0);
  const [showComments, setShowComments] = useState(isTheater);
  const [commentText, setCommentText] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [burstKey, setBurstKey] = useState(0);

  useEffect(() => {
    let active = true;
    setStreamUrl('');
    setStreamError('');

    requestFeedStreamUrl(post.id, post.fileId)
      .then((res) => {
        if (active) setStreamUrl(res.url);
      })
      .catch((err) => {
        if (active) {
          setStreamError(getReadableErrorMessage(err, 'Protected preview unavailable.'));
        }
      });

    return () => {
      active = false;
    };
  }, [post.id, post.fileId, streamTick]);

  const canDelete = isAdmin;

  function handleDoubleTapLike() {
    setBurstKey((k) => k + 1);
    if (!engagement.liked) {
      onToggleLike(post);
    }
  }

  async function handleCommentSubmit(e: FormEvent) {
    e.preventDefault();
    if (!commentText.trim()) return;
    setPostingComment(true);
    try {
      await onAddComment(post.id, commentText.trim());
      setCommentText('');
    } finally {
      setPostingComment(false);
    }
  }

  return (
    <article className="clay-card rounded-2xl overflow-hidden border border-white/60 mb-6 transition-all duration-300">
      {/* Header */}
      <div className="px-4 py-3.5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() =>
            onViewProfile?.({
              uid: post.ownerId,
              displayName: post.ownerDisplayName,
              handle: post.ownerHandle,
              photoURL: post.ownerPhotoURL,
            })
          }
          className="flex items-center gap-3 min-w-0 text-left group"
        >
          {post.ownerPhotoURL ? (
            <img
              src={post.ownerPhotoURL}
              alt={post.ownerDisplayName}
              referrerPolicy="no-referrer"
              className="h-9 w-9 rounded-full object-cover ring-2 ring-[#D96B0F]/60 shrink-0"
            />
          ) : (
            <div className="h-9 w-9 rounded-full bg-[#0891B2]/20 text-[#0891B2] text-sm font-bold flex items-center justify-center ring-2 ring-[#0891B2]/40 shrink-0">
              {post.ownerDisplayName.charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 group-hover:text-[#0891B2] truncate transition-colors">
              {post.ownerDisplayName}
            </p>
            <p className="text-xs text-slate-500 truncate tabular-nums">
              {post.ownerHandle ? `@${post.ownerHandle} · ` : ''}
              {relativeTime(post.createdAt?.toMillis())}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {!isTheater && onOpenTheater && (
            <button
              type="button"
              onClick={() => onOpenTheater(post)}
              aria-label="Open theater view"
              title="Theater view"
              className="p-1.5 rounded-lg text-slate-400 hover:text-[#0891B2] dark:hover:text-[#22D3EE] hover:bg-slate-100 dark:hover:bg-[#171E30]"
            >
              <Maximize2 className="h-4 w-4" />
            </button>
          )}
          {canDelete ? (
            <button
              type="button"
              onClick={() => onDeletePost(post)}
              aria-label="Remove post"
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-[#171E30]"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onReportPost(post)}
              aria-label="Report post"
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-[#171E30]"
            >
              <Flag className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Protected Media Stage with double-tap heart burst */}
      <div className="relative bg-[#0B0E17] min-h-[260px] flex items-center justify-center">
        {!streamUrl && !streamError && (
          <div className="w-full aspect-[4/3] bg-slate-800/40 animate-pulse" />
        )}
        {streamError && (
          <div className="py-16 px-6 text-center space-y-3">
            <p className="text-xs text-slate-400">{streamError}</p>
            <button
              type="button"
              onClick={() => setStreamTick((n) => n + 1)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span>Retry preview</span>
            </button>
          </div>
        )}
        {streamUrl && (
          <ProtectedMediaStage
            key={`${post.id}-${streamTick}-${isTheater}`}
            src={streamUrl}
            mediaType={post.mediaType}
            title={post.fileName}
            mimeType={post.mimeType}
            protectedView
            compact={!isTheater}
            watermarkLabel={currentUser.email}
            onDoubleTapLike={handleDoubleTapLike}
            onRetryStream={() => setStreamTick((n) => n + 1)}
          />
        )}

        <AnimatePresence>
          {burstKey > 0 && (
            <motion.div
              key={burstKey}
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1.15, opacity: 0.95 }}
              exit={{ scale: 1.45, opacity: 0 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
            >
              <Heart className="h-20 w-20 text-white fill-rose-500 drop-shadow-2xl" />
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Actions & Caption */}
      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => onToggleLike(post)}
              className={`inline-flex items-center gap-1.5 text-xs font-medium transition-colors ${
                engagement.liked
                  ? 'text-rose-500'
                  : 'text-slate-700 dark:text-slate-300 hover:text-rose-500'
              }`}
            >
              <Heart className={`h-5 w-5 ${engagement.liked ? 'fill-rose-500' : ''}`} />
              <span className="tabular-nums">{engagement.likeCount}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !showComments;
                setShowComments(next);
                if (next && !engagement.commentsLoaded) {
                  onLoadComments(post.id);
                }
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-[#0891B2] dark:hover:text-[#22D3EE]"
            >
              <MessageCircle className="h-5 w-5" />
              <span className="tabular-nums">{engagement.comments.length}</span>
            </button>

            {onMessageCreator && post.ownerId !== currentUser.uid && (
              <button
                type="button"
                onClick={() =>
                  onMessageCreator({
                    uid: post.ownerId,
                    displayName: post.ownerDisplayName,
                    handle: post.ownerHandle,
                    photoURL: post.ownerPhotoURL,
                  })
                }
                aria-label={`Message ${post.ownerDisplayName}`}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-[#0891B2] dark:hover:text-[#22D3EE]"
              >
                <Send className="h-4 w-4" />
                <span className="hidden sm:inline">Message</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => onToggleSave(post)}
            aria-label={engagement.saved ? 'Remove bookmark' : 'Bookmark post'}
            className={`p-1 rounded transition-colors ${
              engagement.saved
                ? 'text-[#D96B0F]'
                : 'text-slate-600 dark:text-slate-300 hover:text-[#D96B0F]'
            }`}
          >
            <Bookmark className={`h-5 w-5 ${engagement.saved ? 'fill-[#D96B0F]' : ''}`} />
          </button>
        </div>

        <div className="space-y-1">
          <p className="text-sm text-slate-900 dark:text-slate-100 leading-relaxed">
            <span className="font-semibold mr-1.5">{post.ownerDisplayName}</span>
            {post.caption || post.fileName}
          </p>
          {post.tags && post.tags.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {post.tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onSelectTag?.(tag)}
                  className="text-xs text-[#0891B2] dark:text-[#22D3EE] hover:underline"
                >
                  #{tag}
                </button>
              ))}
            </div>
          )}
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {post.mediaType.charAt(0).toUpperCase() + post.mediaType.slice(1)} · {formatBytes(post.sizeBytes)}
          </p>
        </div>

        {/* Comments drawer */}
        {showComments && (
          <div className="pt-3 border-t border-slate-100 dark:border-[#1B2336] space-y-3">
            {engagement.comments.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No comments yet. Start the conversation.
              </p>
            ) : (
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {engagement.comments.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-start justify-between gap-2 text-xs text-slate-700 dark:text-slate-300"
                  >
                    <p className="leading-snug">
                      <span className="font-semibold text-slate-900 dark:text-slate-100 mr-1.5">
                        {c.authorDisplayName}
                      </span>
                      {c.body}
                    </p>
                    {(c.authorId === currentUser.uid || currentUser.role === 'admin') && (
                      <button
                        type="button"
                        onClick={() => void onDeleteComment(post.id, c.id)}
                        aria-label="Delete comment"
                        className="text-slate-400 hover:text-rose-500 shrink-0"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleCommentSubmit} className="flex items-center gap-2">
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                maxLength={500}
                placeholder="Write a comment..."
                className="flex-1 rounded-lg border border-slate-200 dark:border-[#232D45] bg-slate-50 dark:bg-[#0B0E17] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
              />
              <button
                type="submit"
                disabled={postingComment || !commentText.trim()}
                aria-label="Post comment"
                className="clay-btn clay-btn-amber p-2 rounded-xl disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
        )}
      </div>
    </article>
  );
}

export function FeedView({
  profile,
  isAdmin,
  userFiles,
  preselectedFileId,
  onClearPreselectedFile,
  onOpenLibrary,
  onMessageCreator,
  onViewProfile,
  onWorkspaceRefresh,
}: FeedViewProps) {
  const { notify } = useToast();
  const [posts, setPosts] = useState<FeedPostItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [layout, setLayout] = useState<'feed' | 'grid'>('grid');
  const [filterTab, setFilterTab] = useState<FeedFilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState('');
  const [engagementMap, setEngagementMap] = useState<Record<string, PostEngagementState>>({});
  const [activePostModal, setActivePostModal] = useState<FeedPostItem | null>(null);

  // Composer state (admin only)
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerMode, setComposerMode] = useState<'upload' | 'library'>('upload');
  const [selectedFileId, setSelectedFileId] = useState('');
  const [directFile, setDirectFile] = useState<File | null>(null);
  const [directPreviewUrl, setDirectPreviewUrl] = useState('');
  const [caption, setCaption] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);

  useEffect(() => {
    if (!directFile || (!directFile.type.startsWith('image/') && !directFile.type.startsWith('video/'))) {
      setDirectPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(directFile);
    setDirectPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [directFile]);

  const readyFiles = userFiles.filter((f) => !f.isTrashed && f.status === 'ready');
  const selectedLibraryFile = readyFiles.find((f) => f.id === selectedFileId) || null;

  const loadFeed = useCallback(async () => {
    setLoading(true);
    try {
      const list = await listFeedPosts();
      setPosts(list);

      const entries = await Promise.all(
        list.map(async (p) => {
          const [likeState, saved, comments] = await Promise.all([
            getPostLikeState(p.id, profile.uid),
            getPostSavedState(p.id, profile.uid),
            listPostComments(p.id).catch(() => []),
          ]);
          return [
            p.id,
            {
              likeCount: likeState.count,
              liked: likeState.liked,
              saved,
              comments,
              commentsLoaded: true,
            } satisfies PostEngagementState,
          ] as const;
        })
      );
      setEngagementMap(Object.fromEntries(entries));
    } catch (err) {
      notify('Could not load feed', 'error', getReadableErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [profile.uid, notify]);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  // Auto-open composer when navigated from MediaLibraryView "Publish to Feed"
  useEffect(() => {
    if (preselectedFileId && isAdmin) {
      setComposerMode('library');
      setDirectFile(null);
      setSelectedFileId(preselectedFileId);
      setComposerOpen(true);
      onClearPreselectedFile?.();
    } else if (preselectedFileId) {
      onClearPreselectedFile?.();
    }
  }, [preselectedFileId, isAdmin, onClearPreselectedFile]);

  // Close theater / composer modals with Escape key
  useEffect(() => {
    if (!activePostModal && !composerOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (composerOpen) setComposerOpen(false);
        else setActivePostModal(null);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePostModal, composerOpen]);

  const getEngagement = useCallback(
    (postId: string): PostEngagementState =>
      engagementMap[postId] || {
        likeCount: 0,
        liked: false,
        saved: false,
        comments: [],
        commentsLoaded: false,
      },
    [engagementMap]
  );

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase().replace(/^#/, '');
    return posts.filter((post) => {
      if (filterTab === 'saved') {
        if (!getEngagement(post.id).saved) return false;
      } else if (filterTab !== 'all' && post.mediaType !== filterTab) {
        return false;
      }

      if (selectedTag) {
        const hasTag = post.tags?.some((t) => t.toLowerCase() === selectedTag.toLowerCase());
        if (!hasTag) return false;
      }

      if (q) {
        const hay = `${post.caption || ''} ${post.fileName} ${post.ownerDisplayName} ${post.ownerHandle || ''} ${(post.tags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [posts, filterTab, selectedTag, searchQuery, getEngagement]);

  async function handleToggleLike(post: FeedPostItem) {
    const current = getEngagement(post.id);
    const nextLiked = !current.liked;
    setEngagementMap((prev) => ({
      ...prev,
      [post.id]: {
        ...current,
        liked: nextLiked,
        likeCount: Math.max(0, current.likeCount + (nextLiked ? 1 : -1)),
      },
    }));
    try {
      await togglePostLike(post.id, profile.uid, current.liked);
    } catch (err) {
      setEngagementMap((prev) => ({ ...prev, [post.id]: current }));
      notify('Could not update like', 'error', getReadableErrorMessage(err));
    }
  }

  async function handleToggleSave(post: FeedPostItem) {
    const current = getEngagement(post.id);
    const nextSaved = !current.saved;
    setEngagementMap((prev) => ({
      ...prev,
      [post.id]: { ...current, saved: nextSaved },
    }));
    try {
      await togglePostSave(post.id, profile.uid, current.saved);
      notify(nextSaved ? 'Saved to bookmarks' : 'Removed from bookmarks', 'success');
    } catch (err) {
      setEngagementMap((prev) => ({ ...prev, [post.id]: current }));
      notify('Could not update bookmark', 'error', getReadableErrorMessage(err));
    }
  }

  async function handleLoadComments(postId: string) {
    const comments = await listPostComments(postId).catch(() => []);
    setEngagementMap((prev) => ({
      ...prev,
      [postId]: { ...getEngagement(postId), comments, commentsLoaded: true },
    }));
  }

  async function handleAddComment(postId: string, body: string) {
    const created = await addPostComment({
      postId,
      authorId: profile.uid,
      authorDisplayName: profile.displayName,
      authorHandle: profile.handle,
      body,
    });
    const current = getEngagement(postId);
    setEngagementMap((prev) => ({
      ...prev,
      [postId]: {
        ...current,
        comments: [...current.comments, created],
        commentsLoaded: true,
      },
    }));
  }

  async function handleDeleteComment(postId: string, commentId: string) {
    await deletePostComment(postId, commentId);
    const current = getEngagement(postId);
    setEngagementMap((prev) => ({
      ...prev,
      [postId]: {
        ...current,
        comments: current.comments.filter((c) => c.id !== commentId),
      },
    }));
  }

  async function handleDeletePost(post: FeedPostItem) {
    try {
      await deleteServerFeedPost(post.id);
      await deleteFeedPostDoc(post.id);
      setPosts((prev) => prev.filter((p) => p.id !== post.id));
      if (activePostModal?.id === post.id) setActivePostModal(null);
      notify('Post removed from feed', 'success');
    } catch (err) {
      notify('Could not remove post', 'error', getReadableErrorMessage(err));
    }
  }

  async function handleReportPost(post: FeedPostItem) {
    try {
      await createReport({
        reporterId: profile.uid,
        reporterEmail: profile.email,
        targetType: 'file',
        targetId: post.fileId,
        targetName: post.fileName,
        reason: 'Feed moderation report',
        details: `Reported feed post ${post.id}`,
      });
      notify('Report sent for review', 'success');
    } catch (err) {
      notify('Could not submit report', 'error', getReadableErrorMessage(err));
    }
  }

  async function handlePublish(e: FormEvent) {
    e.preventDefault();
    if (!isAdmin) {
      notify('Admin access required', 'error', 'Only administrators can publish media to the gallery.');
      return;
    }
    setPublishing(true);
    setUploadProgress(null);
    try {
      let targetFile: {
        id: string;
        name: string;
        mediaType: MediaCategory;
        mimeType: string;
        sizeBytes: number;
      } | null = null;

      if (composerMode === 'upload') {
        if (!directFile) {
          notify('Choose a photo, video, audio file, or PDF to upload', 'error');
          setPublishing(false);
          return;
        }
        setUploadProgress(2);
        const controller = new AbortController();
        const uploaded = await uploadFileChunked({
          file: directFile,
          signal: controller.signal,
          onProgress: (bytesUploaded, status) => {
            if (status === 'processing') {
              setUploadProgress(99);
            } else {
              setUploadProgress(Math.min(98, Math.round((bytesUploaded / Math.max(1, directFile.size)) * 100)));
            }
          },
        });
        await saveUploadedMediaFile({
          fileId: uploaded.fileId,
          ownerId: profile.uid,
          name: uploaded.fileName,
          originalName: uploaded.originalName,
          mimeType: uploaded.mimeType,
          extension: uploaded.extension,
          mediaType: uploaded.mediaType,
          sizeBytes: uploaded.sizeBytes,
          sha256: uploaded.sha256,
          storageKey: uploaded.storageKey,
        });
        const activeUsed = userFiles
          .filter((f) => !f.isTrashed && f.id !== uploaded.fileId)
          .reduce((s, f) => s + f.sizeBytes, 0);
        await adjustUserStorageUsed(profile.uid, activeUsed + uploaded.sizeBytes);
        await recordUploadJob({
          ownerId: profile.uid,
          fileId: uploaded.fileId,
          fileName: uploaded.fileName,
          mimeType: uploaded.mimeType,
          sizeBytes: uploaded.sizeBytes,
          bytesUploaded: uploaded.sizeBytes,
          status: 'ready',
        }).catch(() => undefined);
        await createAuditLog({
          actorId: profile.uid,
          actorEmail: profile.email,
          action: 'media.uploaded',
          resourceType: 'mediaFile',
          resourceId: uploaded.fileId,
          summary: `Uploaded "${uploaded.fileName}" directly to Visual Feed`,
          severity: 'info',
        }).catch(() => undefined);

        targetFile = {
          id: uploaded.fileId,
          name: uploaded.fileName,
          mediaType: uploaded.mediaType,
          mimeType: uploaded.mimeType,
          sizeBytes: uploaded.sizeBytes,
        };
      } else {
        const existing = readyFiles.find((f) => f.id === selectedFileId);
        if (!existing) {
          notify('Choose a media file to publish', 'error');
          setPublishing(false);
          return;
        }
        targetFile = existing;
      }

      const postId = makeSafeId('pst');
      await publishToServerFeed(postId, targetFile.id);
      const parsedTags = tagsInput
        .split(/[,\s]+/)
        .map((t) => t.trim().replace(/^#/, ''))
        .filter(Boolean)
        .slice(0, 10);

      await createFeedPost({
        postId,
        ownerId: profile.uid,
        ownerDisplayName: profile.displayName,
        ownerHandle: profile.handle,
        ownerPhotoURL: profile.photoURL,
        fileId: targetFile.id,
        fileName: targetFile.name,
        mediaType: targetFile.mediaType,
        mimeType: targetFile.mimeType,
        sizeBytes: targetFile.sizeBytes,
        caption: caption.trim() || targetFile.name,
        tags: parsedTags,
      });

      setComposerOpen(false);
      setSelectedFileId('');
      setDirectFile(null);
      setCaption('');
      setTagsInput('');
      notify('Published to Gallery', 'success', 'Everyone can view your post right away.');
      await loadFeed();
      await onWorkspaceRefresh?.();
    } catch (err) {
      notify('Could not publish post', 'error', getReadableErrorMessage(err));
    } finally {
      setPublishing(false);
      setUploadProgress(null);
    }
  }

  const filterTabs: { id: FeedFilterTab; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'video', label: 'Videos' },
    { id: 'image', label: 'Photos' },
    { id: 'audio', label: 'Audio' },
    { id: 'pdf', label: 'Docs' },
    { id: 'saved', label: 'Saved' },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Gallery
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {isAdmin
              ? 'Publish photos, videos (up to 10 GB), audio, and PDFs to the community gallery.'
              : 'Browse photos, videos, audio, and PDFs published by the gallery admin.'}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <SlidingTabs
            layoutId="feed-layout-pill"
            variant="surface"
            size="sm"
            value={layout}
            onChange={setLayout}
            options={[
              { id: 'grid', ariaLabel: 'Gallery grid view', label: <LayoutGrid className="h-4 w-4" /> },
              { id: 'feed', ariaLabel: 'Feed stream view', label: <Rows3 className="h-4 w-4" /> },
            ]}
          />

          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setComposerMode('upload');
                setDirectFile(null);
                if (readyFiles.length > 0) setSelectedFileId(readyFiles[0].id);
                setComposerOpen(true);
              }}
              className="clay-btn clay-btn-amber inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer shadow-md"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Post to Gallery</span>
            </button>
          )}
        </div>
      </div>

      {/* Highlights Strip (shown when admin or when posts exist) */}
      {(isAdmin || posts.length > 0) && (
        <div className="clay-card rounded-2xl px-4 py-3.5 flex items-center gap-4 overflow-x-auto border border-white/60">
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setComposerMode('upload');
                setDirectFile(null);
                if (readyFiles.length > 0) setSelectedFileId(readyFiles[0].id);
                setComposerOpen(true);
              }}
              className="flex flex-col items-center gap-1.5 shrink-0 group cursor-pointer"
            >
              <div className="h-14 w-14 rounded-full border-2 border-dashed border-[#D96B0F] flex items-center justify-center bg-[#D96B0F]/5 group-hover:bg-[#D96B0F]/15 transition-colors">
                <Plus className="h-5 w-5 text-[#D96B0F]" />
              </div>
              <span className="text-[11px] font-semibold text-slate-700">
                New Post
              </span>
            </button>
          )}

          {posts.slice(0, 12).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setActivePostModal(p)}
              className="flex flex-col items-center gap-1.5 shrink-0 w-16 group cursor-pointer"
            >
              <div className="h-14 w-14 rounded-full p-[2px] bg-gradient-to-tr from-[#D96B0F] to-[#22D3EE] shadow-sm group-hover:scale-105 transition-transform">
                <div className="h-full w-full rounded-full bg-white flex items-center justify-center overflow-hidden">
                  {p.ownerPhotoURL ? (
                    <img
                      src={p.ownerPhotoURL}
                      alt={p.ownerDisplayName}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="text-sm font-bold text-[#0891B2]">
                      {p.ownerDisplayName.charAt(0).toUpperCase()}
                    </span>
                  )}
                </div>
              </div>
              <span className="text-[11px] text-slate-600 truncate w-full text-center font-medium">
                {p.caption || p.fileName}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Category tabs & search */}
      {posts.length > 0 && (
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <SlidingTabs
            layoutId="feed-category-pill"
            value={filterTab}
            onChange={setFilterTab}
            className="overflow-x-auto"
            options={filterTabs}
          />

          <div className="flex items-center gap-2 flex-wrap">
            {selectedTag && (
              <button
                type="button"
                onClick={() => setSelectedTag('')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0891B2]/15 text-[#0891B2] dark:text-[#22D3EE] text-xs font-medium"
              >
                <span>#{selectedTag}</span>
                <X className="h-3 w-3" />
              </button>
            )}
            <div className="relative flex-1 sm:w-64">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search creators, captions, #tags..."
                className="w-full rounded-xl border border-slate-200 dark:border-[#232D45] bg-white/85 dark:bg-[#111624] pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
              />
            </div>
          </div>
        </div>
      )}

      {/* Content Area */}
      {loading ? (
        <div className="max-w-xl mx-auto space-y-6">
          {[1, 2].map((k) => (
            <div
              key={k}
              className="h-80 rounded-2xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] animate-pulse"
            />
          ))}
        </div>
      ) : posts.length === 0 ? (
        <div className="vv-glass rounded-2xl py-16 px-6 text-center">
          <Compass className="h-9 w-9 text-[#0891B2] dark:text-[#22D3EE] mx-auto mb-3" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {isAdmin ? 'Share the first post in the Gallery' : 'No media in the gallery yet'}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 mb-5 max-w-md mx-auto">
            {isAdmin
              ? 'Upload and publish photos, videos, audio clips, or PDFs with unlimited file size.'
              : 'Everything the admin publishes will appear right here for viewing, bookmarking, and discussion.'}
          </p>
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setComposerMode('upload');
                setDirectFile(null);
                if (readyFiles.length > 0) setSelectedFileId(readyFiles[0].id);
                setComposerOpen(true);
              }}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg"
            >
              Publish First Post
            </button>
          )}
        </div>
      ) : filteredPosts.length === 0 ? (
        <div className="vv-glass rounded-2xl py-14 px-6 text-center space-y-3">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            No matching posts found
          </p>
          <button
            type="button"
            onClick={() => {
              setFilterTab('all');
              setSelectedTag('');
              setSearchQuery('');
            }}
            className="px-3.5 py-1.5 text-xs font-medium text-[#0891B2] dark:text-[#22D3EE] hover:underline"
          >
            Reset filters
          </button>
        </div>
      ) : layout === 'feed' ? (
        <div className="max-w-xl mx-auto space-y-6">
          {filteredPosts.map((post) => (
            <FeedCard
              key={post.id}
              post={post}
              currentUser={profile}
              isAdmin={isAdmin}
              engagement={getEngagement(post.id)}
              onToggleLike={handleToggleLike}
              onToggleSave={handleToggleSave}
              onLoadComments={handleLoadComments}
              onAddComment={handleAddComment}
              onDeleteComment={handleDeleteComment}
              onDeletePost={handleDeletePost}
              onReportPost={handleReportPost}
              onSelectTag={(tag) => setSelectedTag(tag)}
              onOpenTheater={(p) => setActivePostModal(p)}
              onMessageCreator={onMessageCreator}
              onViewProfile={onViewProfile}
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredPosts.map((post) => (
            <ExploreGridTile
              key={post.id}
              post={post}
              engagement={getEngagement(post.id)}
              onSelect={() => setActivePostModal(post)}
            />
          ))}
        </div>
      )}

      {/* Theater Modal for Explore grid / Story / Expand click */}
      {activePostModal && (
        <div
          className="fixed inset-0 z-[80] bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={`Viewing ${activePostModal.caption || activePostModal.fileName}`}
        >
          <div
            className={`relative w-full ${
              activePostModal.mediaType === 'video' || activePostModal.mediaType === 'pdf'
                ? 'max-w-4xl'
                : 'max-w-2xl'
            } max-h-[94vh] overflow-y-auto rounded-2xl`}
          >
            <button
              type="button"
              onClick={() => setActivePostModal(null)}
              aria-label="Close post"
              className="fixed top-4 right-4 z-[85] p-2 rounded-full bg-slate-900/90 border border-slate-700 text-white hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
            <FeedCard
              post={activePostModal}
              currentUser={profile}
              isAdmin={isAdmin}
              engagement={getEngagement(activePostModal.id)}
              isTheater
              onToggleLike={handleToggleLike}
              onToggleSave={handleToggleSave}
              onLoadComments={handleLoadComments}
              onAddComment={handleAddComment}
              onDeleteComment={handleDeleteComment}
              onDeletePost={handleDeletePost}
              onReportPost={handleReportPost}
              onSelectTag={(tag) => {
                setSelectedTag(tag);
                setActivePostModal(null);
              }}
              onMessageCreator={onMessageCreator}
              onViewProfile={(creator) => {
                setActivePostModal(null);
                onViewProfile?.(creator);
              }}
            />
          </div>
        </div>
      )}

      {/* Publish to Gallery Composer (Admin Only) */}
      {composerOpen && isAdmin && (
        <div
          className="fixed inset-0 z-[85] bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4 clean-fade-in"
          role="dialog"
          aria-modal="true"
          aria-labelledby="feed-composer-title"
        >
          <div className="w-full max-w-lg rounded-3xl clay-card border border-white/70 shadow-2xl overflow-hidden clean-fade-in">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h2 id="feed-composer-title" className="text-base font-semibold">
                  Publish to Gallery
                </h2>
                <p className="text-xs text-slate-500">
                  Admin uploads have no size limit and appear view-only in the Gallery.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                aria-label="Close composer"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handlePublish} className="p-6 space-y-4">
              <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100">
                <button
                  type="button"
                  onClick={() => setComposerMode('upload')}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    composerMode === 'upload'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Upload New Media
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setComposerMode('library');
                    if (!selectedFileId && readyFiles.length > 0) {
                      setSelectedFileId(readyFiles[0].id);
                    }
                  }}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    composerMode === 'library'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Choose From My Files ({readyFiles.length})
                </button>
              </div>

              {composerMode === 'upload' ? (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Pick photo, video, audio, or PDF
                  </label>
                  <input
                    type="file"
                    accept={ACCEPT_ATTRIBUTE}
                    onChange={(e) => {
                      const picked = e.target.files?.[0] || null;
                      setDirectFile(picked);
                    }}
                    className="w-full rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-3 text-xs text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-[#D96B0F] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-[#BE5B09]"
                  />
                  {directFile && (
                    <div className="mt-2.5 space-y-2">
                      {directPreviewUrl && directFile.type.startsWith('image/') && (
                        <img
                          src={directPreviewUrl}
                          alt={directFile.name}
                          className="w-full h-44 object-cover rounded-xl border border-slate-200"
                        />
                      )}
                      {directPreviewUrl && directFile.type.startsWith('video/') && (
                        <video
                          src={directPreviewUrl}
                          muted
                          controls
                          playsInline
                          preload="metadata"
                          className="w-full h-44 object-cover rounded-xl bg-black border border-slate-200"
                        />
                      )}
                      <p className="text-xs text-slate-500 truncate">
                        Selected: {directFile.name} ({formatBytes(directFile.size)})
                      </p>
                    </div>
                  )}
                </div>
              ) : readyFiles.length === 0 ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-center space-y-2">
                  <p className="text-xs text-slate-600">
                    Your library has no uploaded media yet. Switch to Upload New Media above or open My Files.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setComposerOpen(false);
                      onOpenLibrary();
                    }}
                    className="text-xs font-semibold text-[#0891B2] hover:underline"
                  >
                    Open My Files
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <label className="block text-xs font-medium text-slate-700">
                    Select media from your library
                  </label>
                  <select
                    value={selectedFileId}
                    onChange={(e) => setSelectedFileId(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
                  >
                    {readyFiles.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} ({f.mediaType.toUpperCase()} · {formatBytes(f.sizeBytes)})
                      </option>
                    ))}
                  </select>
                  {selectedLibraryFile && (
                    <MediaThumbnail
                      fileId={selectedLibraryFile.id}
                      mediaType={selectedLibraryFile.mediaType}
                      name={selectedLibraryFile.name}
                      extension={selectedLibraryFile.extension}
                      className="w-full h-44 rounded-xl border border-slate-200"
                    />
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Caption
                </label>
                <textarea
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  rows={3}
                  maxLength={800}
                  placeholder="Share the story behind this visual..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#0891B2] resize-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Tags (optional, comma separated)
                </label>
                <input
                  type="text"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="photography, cinema, dusk"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
                />
              </div>

              {publishing && uploadProgress !== null && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-600 tabular-nums">
                    <span>Uploading media...</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className="h-full bg-[#D96B0F] transition-all duration-200"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setComposerOpen(false)}
                  className="clay-btn clay-btn-surface px-4 py-2 text-xs font-semibold text-slate-700 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    publishing ||
                    (composerMode === 'upload' ? !directFile : !selectedFileId)
                  }
                  className="clay-btn clay-btn-amber px-5 py-2 text-xs font-semibold text-white rounded-xl disabled:opacity-60 cursor-pointer shadow-md"
                >
                  {publishing
                    ? 'Publishing...'
                    : (composerMode === 'upload'
                        ? directFile?.type.startsWith('video/')
                        : selectedLibraryFile?.mediaType === 'video')
                    ? 'Publish Video to Feed'
                    : 'Publish to Feed'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
