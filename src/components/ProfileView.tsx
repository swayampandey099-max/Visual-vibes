import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Check,
  Edit3,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  Flag,
  FolderOpen,
  Heart,
  LayoutGrid,
  Mail,
  Maximize2,
  MessageCircle,
  Play,
  Plus,
  RotateCw,
  Rows3,
  Send,
  Settings,
  Trash2,
  UploadCloud,
  Sparkles,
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
  listPublicProfiles,
  makeSafeId,
  recordUploadJob,
  saveUploadedMediaFile,
  togglePostLike,
  togglePostSave,
  updateUserProfile,
} from '../services/database';
import { ACCEPT_ATTRIBUTE, formatBytes, type MediaCategory } from '../shared/mediaConfig';
import type {
  FeedCommentItem,
  FeedPostItem,
  MediaFileItem,
  PublicProfileItem,
  UserProfile,
} from '../types/models';
import { ProtectedMediaStage } from './ProtectedMediaStage';
import { useToast } from './ToastProvider';

interface ProfileViewProps {
  viewerProfile: UserProfile;
  isAdmin: boolean;
  targetCreator?: PublicProfileItem | null;
  userFiles: MediaFileItem[];
  onBackToOwnProfile?: () => void;
  onOpenGallery?: () => void;
  onOpenSettings?: () => void;
  onOpenLibrary?: () => void;
  onMessageCreator?: (creator: PublicProfileItem) => void;
  onWorkspaceRefresh?: () => Promise<void> | void;
}

interface PostEngagement {
  likeCount: number;
  liked: boolean;
  saved: boolean;
  comments: FeedCommentItem[];
}

type ProfileTab = 'all' | MediaCategory | 'saved';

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

function MediaIcon({ type }: { type: MediaCategory }) {
  if (type === 'image') return <FileImage className="h-7 w-7 text-[#0891B2]" />;
  if (type === 'video') return <FileVideo className="h-7 w-7 text-[#D96B0F]" />;
  if (type === 'audio') return <FileAudio className="h-7 w-7 text-emerald-600" />;
  return <FileText className="h-7 w-7 text-slate-600" />;
}

function ProfileGridTile({
  post,
  engagement,
  onSelect,
}: {
  post: FeedPostItem;
  engagement: PostEngagement;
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
      { rootMargin: '140px' }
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
      className="group relative aspect-square rounded-2xl clay-card border border-white/60 bg-[#0B0E17] overflow-hidden text-left hover:scale-[1.02] transition-all duration-300 shadow-md hover:shadow-xl cursor-pointer"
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
            <div className="absolute inset-0 flex flex-col items-center justify-center p-4 bg-slate-100">
              <MediaIcon type={post.mediaType} />
            </div>
          )}
        </>
      ) : previewUrl && post.mediaType === 'video' ? (
        <video
          src={previewUrl}
          muted
          playsInline
          preload="metadata"
          controlsList="nodownload"
          onContextMenu={(e) => e.preventDefault()}
          className="vv-protected-media absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-4 bg-slate-100">
          <MediaIcon type={post.mediaType} />
          <span className="mt-2 text-xs font-medium text-slate-700 truncate max-w-full px-2">
            {post.fileName}
          </span>
        </div>
      )}

      {post.mediaType === 'video' && (
        <span className="absolute top-3 right-3 z-10 h-8 w-8 rounded-full bg-black/60 border border-white/20 text-white flex items-center justify-center">
          <Play className="h-3.5 w-3.5 fill-white ml-0.5" />
        </span>
      )}

      <div className="absolute inset-x-0 bottom-0 z-10 p-3.5 bg-gradient-to-t from-black/85 via-black/45 to-transparent">
        <p className="text-xs font-semibold text-white line-clamp-1">
          {post.caption || post.fileName}
        </p>
        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-200 tabular-nums">
          <span>{relativeTime(post.createdAt?.toMillis())}</span>
          <span className="inline-flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1">
              <Heart className={`h-3 w-3 ${engagement.liked ? 'fill-rose-500 text-rose-500' : ''}`} />
              {engagement.likeCount}
            </span>
            <span className="inline-flex items-center gap-1">
              <MessageCircle className="h-3 w-3" />
              {engagement.comments.length}
            </span>
          </span>
        </div>
      </div>
    </button>
  );
}

function ProfilePostCard({
  post,
  viewer,
  isAdmin,
  engagement,
  isTheater = false,
  onToggleLike,
  onToggleSave,
  onAddComment,
  onDeleteComment,
  onDeletePost,
  onReportPost,
  onOpenTheater,
}: {
  post: FeedPostItem;
  viewer: UserProfile;
  isAdmin: boolean;
  engagement: PostEngagement;
  isTheater?: boolean;
  onToggleLike: (post: FeedPostItem) => void;
  onToggleSave: (post: FeedPostItem) => void;
  onAddComment: (postId: string, body: string) => Promise<void>;
  onDeleteComment: (postId: string, commentId: string) => Promise<void>;
  onDeletePost: (post: FeedPostItem) => void;
  onReportPost: (post: FeedPostItem) => void;
  onOpenTheater?: (post: FeedPostItem) => void;
}) {
  const [streamUrl, setStreamUrl] = useState('');
  const [streamError, setStreamError] = useState('');
  const [streamTick, setStreamTick] = useState(0);
  const [showComments, setShowComments] = useState(isTheater);
  const [commentBody, setCommentBody] = useState('');
  const [postingComment, setPostingComment] = useState(false);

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
          setStreamError(getReadableErrorMessage(err, 'Preview unavailable.'));
        }
      });

    return () => {
      active = false;
    };
  }, [post.id, post.fileId, streamTick]);

  const canDelete = isAdmin;

  async function submitComment(e: FormEvent) {
    e.preventDefault();
    if (!commentBody.trim()) return;
    setPostingComment(true);
    try {
      await onAddComment(post.id, commentBody.trim());
      setCommentBody('');
    } finally {
      setPostingComment(false);
    }
  }

  return (
    <article className="clay-card rounded-2xl overflow-hidden border border-white/60 mb-6 transition-all duration-300">
      <div className="px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {post.ownerPhotoURL ? (
            <img
              src={post.ownerPhotoURL}
              alt={post.ownerDisplayName}
              referrerPolicy="no-referrer"
              className="h-9 w-9 rounded-full object-cover ring-2 ring-[#D96B0F]/50 shrink-0"
            />
          ) : (
            <div className="h-9 w-9 rounded-full bg-[#0891B2]/20 text-[#0891B2] text-sm font-bold flex items-center justify-center shrink-0">
              {post.ownerDisplayName.charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 truncate">{post.ownerDisplayName}</p>
            <p className="text-xs text-slate-500 truncate tabular-nums">
              {post.ownerHandle ? `@${post.ownerHandle} · ` : ''}
              {relativeTime(post.createdAt?.toMillis())}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!isTheater && onOpenTheater && (
            <button
              type="button"
              onClick={() => onOpenTheater(post)}
              aria-label="Open theater view"
              className="p-1.5 rounded-lg text-slate-500 hover:text-[#0891B2] hover:bg-slate-100"
            >
              <Maximize2 className="h-4 w-4" />
            </button>
          )}
          {canDelete ? (
            <button
              type="button"
              onClick={() => onDeletePost(post)}
              aria-label="Delete post"
              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-500 hover:bg-slate-100"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onReportPost(post)}
              aria-label="Report post"
              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-500 hover:bg-slate-100"
            >
              <Flag className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <div className="relative bg-[#0B0E17] min-h-[240px] flex items-center justify-center">
        {!streamUrl && !streamError && <div className="w-full aspect-[4/3] bg-slate-800/40 animate-pulse" />}
        {streamError && (
          <div className="py-14 px-6 text-center space-y-3">
            <p className="text-xs text-slate-300">{streamError}</p>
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
            watermarkLabel={viewer.email}
            onRetryStream={() => setStreamTick((n) => n + 1)}
          />
        )}
      </div>

      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => onToggleLike(post)}
              className={`inline-flex items-center gap-1.5 text-xs font-medium transition-colors ${
                engagement.liked ? 'text-rose-500' : 'text-slate-700 hover:text-rose-500'
              }`}
            >
              <Heart className={`h-5 w-5 ${engagement.liked ? 'fill-rose-500' : ''}`} />
              <span className="tabular-nums">{engagement.likeCount}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowComments((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-[#0891B2]"
            >
              <MessageCircle className="h-5 w-5" />
              <span className="tabular-nums">{engagement.comments.length}</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => onToggleSave(post)}
            aria-label={engagement.saved ? 'Remove bookmark' : 'Bookmark post'}
            className={engagement.saved ? 'text-[#D96B0F]' : 'text-slate-600 hover:text-[#D96B0F]'}
          >
            <Bookmark className={`h-5 w-5 ${engagement.saved ? 'fill-[#D96B0F]' : ''}`} />
          </button>
        </div>

        <p className="text-sm text-slate-900 leading-relaxed">
          <span className="font-semibold mr-1.5">{post.ownerDisplayName}</span>
          {post.caption || post.fileName}
        </p>

        {post.tags && post.tags.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {post.tags.map((tag) => (
              <span key={tag} className="text-xs text-[#0891B2]">
                #{tag}
              </span>
            ))}
          </div>
        )}

        <p className="text-xs text-slate-500 tabular-nums">
          {post.mediaType.charAt(0).toUpperCase() + post.mediaType.slice(1)} · {formatBytes(post.sizeBytes)}
        </p>

        {showComments && (
          <div className="pt-3 border-t border-slate-200/70 space-y-3">
            {engagement.comments.length === 0 ? (
              <p className="text-xs text-slate-500">No comments yet.</p>
            ) : (
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {engagement.comments.map((c) => (
                  <div key={c.id} className="flex items-start justify-between gap-2 text-xs text-slate-700">
                    <p className="leading-snug">
                      <span className="font-semibold text-slate-900 mr-1.5">{c.authorDisplayName}</span>
                      {c.body}
                    </p>
                    {(c.authorId === viewer.uid || viewer.role === 'admin') && (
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

            <form onSubmit={submitComment} className="flex items-center gap-2">
              <input
                type="text"
                value={commentBody}
                onChange={(e) => setCommentBody(e.target.value)}
                maxLength={500}
                placeholder="Write a comment..."
                className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
              />
              <button
                type="submit"
                disabled={postingComment || !commentBody.trim()}
                aria-label="Post comment"
                className="p-2 rounded-lg bg-[#D96B0F] hover:bg-[#BE5B09] text-white disabled:opacity-50"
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

export function ProfileView({
  viewerProfile,
  isAdmin,
  targetCreator,
  userFiles,
  onBackToOwnProfile,
  onOpenGallery,
  onOpenSettings,
  onOpenLibrary,
  onMessageCreator,
  onWorkspaceRefresh,
}: ProfileViewProps) {
  const { notify } = useToast();
  const isOwnProfile = !targetCreator || targetCreator.uid === viewerProfile.uid;
  const activeCreatorUid = targetCreator?.uid || viewerProfile.uid;

  const [creatorMeta, setCreatorMeta] = useState<PublicProfileItem>({
    uid: activeCreatorUid,
    displayName: isOwnProfile ? viewerProfile.displayName : targetCreator?.displayName || 'Creator',
    handle: isOwnProfile ? viewerProfile.handle : targetCreator?.handle,
    photoURL: isOwnProfile ? viewerProfile.photoURL : targetCreator?.photoURL,
  });
  const [allPosts, setAllPosts] = useState<FeedPostItem[]>([]);
  const [engagementMap, setEngagementMap] = useState<Record<string, PostEngagement>>({});
  const canPostUser = isAdmin || Boolean(viewerProfile?.canPost);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ProfileTab>(isOwnProfile && !canPostUser ? 'saved' : 'all');
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [activePostModal, setActivePostModal] = useState<FeedPostItem | null>(null);
  const [payModalOpen, setPayModalOpen] = useState(false);

  // Edit profile state
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState(viewerProfile.displayName);
  const [editHandle, setEditHandle] = useState(viewerProfile.handle || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Quick post composer state (admin only)
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerMode, setComposerMode] = useState<'upload' | 'library'>('upload');
  const [directFile, setDirectFile] = useState<File | null>(null);
  const [selectedFileId, setSelectedFileId] = useState('');
  const [caption, setCaption] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);

  const readyFiles = userFiles.filter((f) => !f.isTrashed && f.status === 'ready');

  useEffect(() => {
    if (isOwnProfile) {
      setCreatorMeta({
        uid: viewerProfile.uid,
        displayName: viewerProfile.displayName,
        handle: viewerProfile.handle,
        photoURL: viewerProfile.photoURL,
      });
      setEditName(viewerProfile.displayName);
      setEditHandle(viewerProfile.handle || '');
    } else if (targetCreator) {
      setCreatorMeta(targetCreator);
    }
    setTab(isOwnProfile && !canPostUser ? 'saved' : 'all');
  }, [isOwnProfile, canPostUser, viewerProfile, targetCreator]);

  const loadProfileFeed = useCallback(async () => {
    setLoading(true);
    try {
      const [postsList, publicList] = await Promise.all([
        listFeedPosts(),
        isOwnProfile ? Promise.resolve([]) : listPublicProfiles(80).catch(() => []),
      ]);
      setAllPosts(postsList);

      if (!isOwnProfile) {
        const matched = publicList.find((p) => p.uid === activeCreatorUid);
        if (matched) setCreatorMeta(matched);
      }

      const relevantPosts = isOwnProfile
        ? postsList
        : postsList.filter((p) => p.ownerId === activeCreatorUid);

      const entries = await Promise.all(
        relevantPosts.map(async (p) => {
          const [likeState, saved, comments] = await Promise.all([
            getPostLikeState(p.id, viewerProfile.uid),
            getPostSavedState(p.id, viewerProfile.uid),
            listPostComments(p.id).catch(() => []),
          ]);
          return [
            p.id,
            {
              likeCount: likeState.count,
              liked: likeState.liked,
              saved,
              comments,
            } satisfies PostEngagement,
          ] as const;
        })
      );
      setEngagementMap(Object.fromEntries(entries));
    } catch (err) {
      notify('Could not load profile posts', 'error', getReadableErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeCreatorUid, isOwnProfile, viewerProfile.uid, notify]);

  useEffect(() => {
    void loadProfileFeed();
  }, [loadProfileFeed]);

  const getEngagement = useCallback(
    (postId: string): PostEngagement =>
      engagementMap[postId] || { likeCount: 0, liked: false, saved: false, comments: [] },
    [engagementMap]
  );

  const creatorPosts = useMemo(
    () => allPosts.filter((p) => p.ownerId === activeCreatorUid),
    [allPosts, activeCreatorUid]
  );

  const savedPosts = useMemo(
    () => allPosts.filter((p) => getEngagement(p.id).saved),
    [allPosts, getEngagement]
  );

  const displayedPosts = useMemo(() => {
    if (tab === 'saved' && isOwnProfile) return savedPosts;
    if (tab === 'all') return creatorPosts;
    return creatorPosts.filter((p) => p.mediaType === tab);
  }, [tab, isOwnProfile, savedPosts, creatorPosts]);

  const stats = useMemo(() => {
    const totalLikes = creatorPosts.reduce((sum, p) => sum + getEngagement(p.id).likeCount, 0);
    const totalComments = creatorPosts.reduce(
      (sum, p) => sum + getEngagement(p.id).comments.length,
      0
    );
    const photoCount = creatorPosts.filter((p) => p.mediaType === 'image').length;
    const videoCount = creatorPosts.filter((p) => p.mediaType === 'video').length;
    return {
      totalPosts: creatorPosts.length,
      totalLikes,
      totalComments,
      photoCount,
      videoCount,
    };
  }, [creatorPosts, getEngagement]);

  async function handleSaveEditProfile(e: FormEvent) {
    e.preventDefault();
    const cleanName = editName.trim().slice(0, 100);
    const cleanHandle = editHandle
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_.-]/g, '')
      .slice(0, 60);
    if (!cleanName) {
      notify('Display name is required', 'error');
      return;
    }
    setSavingProfile(true);
    try {
      await updateUserProfile(viewerProfile.uid, {
        displayName: cleanName,
        handle: cleanHandle || 'creator',
      });
      setCreatorMeta((prev) => ({ ...prev, displayName: cleanName, handle: cleanHandle || 'creator' }));
      setEditing(false);
      notify('Profile updated', 'success');
      await onWorkspaceRefresh?.();
    } catch (err) {
      notify('Could not update profile', 'error', getReadableErrorMessage(err));
    } finally {
      setSavingProfile(false);
    }
  }

  async function handlePublishFromProfile(e: FormEvent) {
    e.preventDefault();
    if (!isAdmin) {
      notify('Admin access required', 'error', 'Only administrators can publish media.');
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
          ownerId: viewerProfile.uid,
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
        await adjustUserStorageUsed(viewerProfile.uid, activeUsed + uploaded.sizeBytes);
        await recordUploadJob({
          ownerId: viewerProfile.uid,
          fileId: uploaded.fileId,
          fileName: uploaded.fileName,
          mimeType: uploaded.mimeType,
          sizeBytes: uploaded.sizeBytes,
          bytesUploaded: uploaded.sizeBytes,
          status: 'ready',
        }).catch(() => undefined);
        await createAuditLog({
          actorId: viewerProfile.uid,
          actorEmail: viewerProfile.email,
          action: 'media.uploaded',
          resourceType: 'mediaFile',
          resourceId: uploaded.fileId,
          summary: `Uploaded "${uploaded.fileName}" from Profile`,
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
          notify('Choose a media file to post', 'error');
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
        ownerId: viewerProfile.uid,
        ownerDisplayName: viewerProfile.displayName,
        ownerHandle: viewerProfile.handle,
        ownerPhotoURL: viewerProfile.photoURL,
        fileId: targetFile.id,
        fileName: targetFile.name,
        mediaType: targetFile.mediaType,
        mimeType: targetFile.mimeType,
        sizeBytes: targetFile.sizeBytes,
        caption: caption.trim() || targetFile.name,
        tags: parsedTags,
      });

      setComposerOpen(false);
      setDirectFile(null);
      setSelectedFileId('');
      setCaption('');
      setTagsInput('');
      notify('Post published', 'success', 'Your post is now live in the Gallery.');
      await loadProfileFeed();
      await onWorkspaceRefresh?.();
    } catch (err) {
      notify('Could not publish post', 'error', getReadableErrorMessage(err));
    } finally {
      setPublishing(false);
      setUploadProgress(null);
    }
  }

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
      await togglePostLike(post.id, viewerProfile.uid, current.liked);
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
      await togglePostSave(post.id, viewerProfile.uid, current.saved);
      notify(nextSaved ? 'Saved to bookmarks' : 'Removed from bookmarks', 'success');
    } catch (err) {
      setEngagementMap((prev) => ({ ...prev, [post.id]: current }));
      notify('Could not update bookmark', 'error', getReadableErrorMessage(err));
    }
  }

  async function handleAddComment(postId: string, body: string) {
    const created = await addPostComment({
      postId,
      authorId: viewerProfile.uid,
      authorDisplayName: viewerProfile.displayName,
      authorHandle: viewerProfile.handle,
      body,
    });
    const current = getEngagement(postId);
    setEngagementMap((prev) => ({
      ...prev,
      [postId]: { ...current, comments: [...current.comments, created] },
    }));
  }

  async function handleDeleteComment(postId: string, commentId: string) {
    await deletePostComment(postId, commentId);
    const current = getEngagement(postId);
    setEngagementMap((prev) => ({
      ...prev,
      [postId]: { ...current, comments: current.comments.filter((c) => c.id !== commentId) },
    }));
  }

  async function handleDeletePost(post: FeedPostItem) {
    try {
      await deleteServerFeedPost(post.id);
      await deleteFeedPostDoc(post.id);
      setAllPosts((prev) => prev.filter((p) => p.id !== post.id));
      if (activePostModal?.id === post.id) setActivePostModal(null);
      notify('Post removed', 'success');
    } catch (err) {
      notify('Could not remove post', 'error', getReadableErrorMessage(err));
    }
  }

  async function handleReportPost(post: FeedPostItem) {
    try {
      await createReport({
        reporterId: viewerProfile.uid,
        reporterEmail: viewerProfile.email,
        targetType: 'file',
        targetId: post.fileId,
        targetName: post.fileName,
        reason: 'Profile post report',
        details: `Reported post ${post.id}`,
      });
      notify('Report submitted', 'success');
    } catch (err) {
      notify('Could not submit report', 'error', getReadableErrorMessage(err));
    }
  }

  const tabs: { id: ProfileTab; label: string }[] =
    isOwnProfile && !isAdmin
      ? [{ id: 'saved', label: `Saved (${savedPosts.length})` }]
      : [
          { id: 'all', label: `All (${creatorPosts.length})` },
          { id: 'image', label: `Photos (${stats.photoCount})` },
          { id: 'video', label: `Videos (${stats.videoCount})` },
          { id: 'audio', label: 'Audio' },
          { id: 'pdf', label: 'Docs' },
          ...(isOwnProfile ? [{ id: 'saved' as ProfileTab, label: `Saved (${savedPosts.length})` }] : []),
        ];

  return (
    <div className="space-y-6">
      {!isOwnProfile && onBackToOwnProfile && (
        <button
          type="button"
          onClick={onBackToOwnProfile}
          className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 hover:text-[#0891B2] transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to my profile</span>
        </button>
      )}

      {/* Request to post & ₹699 payment banner for non-authorized users */}
      {isOwnProfile && !canPostUser && (
        <div className="mb-6 p-6 sm:p-7 rounded-3xl clay-card border border-amber-200/90 bg-gradient-to-r from-amber-50/95 via-orange-50/90 to-amber-100/70 text-amber-950 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5 shadow-lg">
          <div className="flex items-start gap-4">
            <div className="p-3 rounded-2xl bg-amber-500 text-white shrink-0 mt-0.5 shadow-md">
              <Sparkles className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-base font-bold flex items-center gap-2">
                <span>Unlock Gallery Posting & Watermark-Free Downloads</span>
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-200 text-amber-950 font-bold shadow-xs">₹699</span>
              </h2>
              <p className="text-xs text-amber-800 mt-1 leading-relaxed max-w-xl font-medium">
                Get lifetime publishing access to the Visual Vibes gallery and unwatermarked downloads. Confirm the ₹699 payment to automatically email admins for approval!
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPayModalOpen(true)}
            className="clay-btn clay-btn-amber px-6 py-2.5 rounded-2xl text-white text-xs font-bold shrink-0 transition-all flex items-center gap-2 cursor-pointer shadow-md"
          >
            <span>Request to Post (₹699)</span>
          </button>
        </div>
      )}

      {/* Profile Header */}
      <section className="clay-card rounded-3xl p-6 sm:p-8 border border-white/60 mb-6 shadow-xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex items-center gap-5 min-w-0">
            <div className="h-20 w-20 sm:h-24 sm:w-24 rounded-full p-[3px] bg-gradient-to-tr from-[#D96B0F] to-[#0891B2] shrink-0 shadow-sm">
              <div className="h-full w-full rounded-full bg-white overflow-hidden flex items-center justify-center">
                {creatorMeta.photoURL ? (
                  <img
                    src={creatorMeta.photoURL}
                    alt={creatorMeta.displayName}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="text-2xl font-bold text-[#0891B2]">
                    {creatorMeta.displayName.charAt(0).toUpperCase()}
                  </span>
                )}
              </div>
            </div>

            <div className="min-w-0 space-y-1.5">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900 truncate">
                  {creatorMeta.displayName}
                </h1>
                {creatorMeta.handle && (
                  <span className="text-sm font-semibold text-[#0891B2]">@{creatorMeta.handle}</span>
                )}
              </div>
              {isOwnProfile && (
                <p className="text-xs text-slate-500 truncate font-medium">{viewerProfile.email}</p>
              )}

              {(!isOwnProfile || isAdmin) ? (
                <div className="flex items-center flex-wrap gap-5 pt-2 text-xs text-slate-600 tabular-nums">
                  <span>
                    <strong className="text-sm font-bold text-slate-900 mr-1">{stats.totalPosts}</strong>
                    {stats.totalPosts === 1 ? 'post' : 'posts'}
                  </span>
                  <span>
                    <strong className="text-sm font-bold text-slate-900 mr-1">{stats.totalLikes}</strong>
                    {stats.totalLikes === 1 ? 'like' : 'likes'}
                  </span>
                  <span>
                    <strong className="text-sm font-bold text-slate-900 mr-1">{stats.totalComments}</strong>
                    {stats.totalComments === 1 ? 'comment' : 'comments'}
                  </span>
                  {isOwnProfile && isAdmin && (
                    <span>
                      <strong className="text-sm font-bold text-slate-900 mr-1">{readyFiles.length}</strong>
                      library files
                    </span>
                  )}
                </div>
              ) : (
                <div className="flex items-center flex-wrap gap-5 pt-2 text-xs text-slate-600 tabular-nums">
                  <span>
                    <strong className="text-sm font-bold text-slate-900 mr-1">{savedPosts.length}</strong>
                    saved in gallery
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {isOwnProfile ? (
              <>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setComposerMode('upload');
                      setDirectFile(null);
                      if (readyFiles.length > 0) setSelectedFileId(readyFiles[0].id);
                      setComposerOpen(true);
                    }}
                    className="clay-btn clay-btn-amber inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl cursor-pointer shadow-md"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>New Post</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditing((v) => !v)}
                  className="clay-btn clay-btn-surface inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 rounded-xl cursor-pointer"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>Edit Profile</span>
                </button>
                {isAdmin && onOpenLibrary && (
                  <button
                    type="button"
                    onClick={onOpenLibrary}
                    className="clay-btn clay-btn-surface inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 rounded-xl cursor-pointer"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>My Files</span>
                  </button>
                )}
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    aria-label="Account settings"
                    className="clay-btn clay-btn-surface p-2 text-slate-600 hover:text-slate-900 rounded-xl cursor-pointer"
                  >
                    <Settings className="h-4 w-4" />
                  </button>
                )}
              </>
            ) : (
              onMessageCreator && (
                <button
                  type="button"
                  onClick={() => onMessageCreator(creatorMeta)}
                  className="clay-btn clay-btn-cyan inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl cursor-pointer shadow-md"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Message {creatorMeta.displayName.split(' ')[0]}</span>
                </button>
              )
            )}
          </div>
        </div>

        {/* Inline Edit Profile Form */}
        {isOwnProfile && editing && (
          <form
            onSubmit={handleSaveEditProfile}
            className="mt-6 pt-6 border-t border-slate-200/80 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
          >
            <div>
              <label htmlFor="profile-edit-name" className="block text-xs font-medium text-slate-700 mb-1">
                Display Name
              </label>
              <input
                id="profile-edit-name"
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                maxLength={100}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
              />
            </div>
            <div>
              <label htmlFor="profile-edit-handle" className="block text-xs font-medium text-slate-700 mb-1">
                Handle
              </label>
              <input
                id="profile-edit-handle"
                type="text"
                value={editHandle}
                onChange={(e) => setEditHandle(e.target.value)}
                maxLength={60}
                placeholder="creator_handle"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={savingProfile}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0891B2] hover:bg-[#0E7490] text-xs font-semibold text-white disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                <span>{savingProfile ? 'Saving...' : 'Save'}</span>
              </button>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Filter Tabs + Layout Switch */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-1.5 p-1.5 rounded-2xl clay-island border border-white/60 overflow-x-auto w-fit max-w-full">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-all whitespace-nowrap cursor-pointer ${
                tab === t.id
                  ? 'clay-btn clay-btn-amber'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center p-1 rounded-xl clay-island border border-white/60 w-fit">
          <button
            type="button"
            onClick={() => setLayout('grid')}
            aria-label="Grid layout"
            className={`p-1.5 rounded-lg transition-all ${
              layout === 'grid'
                ? 'clay-btn-surface text-slate-900 font-semibold shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <LayoutGrid className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setLayout('list')}
            aria-label="Feed list layout"
            className={`p-1.5 rounded-lg transition-all ${
              layout === 'list'
                ? 'clay-btn-surface text-slate-900 font-semibold shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <Rows3 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Posts Grid or List */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((k) => (
            <div key={k} className="aspect-square rounded-xl bg-slate-200/70 animate-pulse" />
          ))}
        </div>
      ) : displayedPosts.length === 0 ? (
        <div className="vv-glass rounded-2xl py-16 px-6 text-center space-y-3">
          <p className="text-base font-semibold text-slate-900">
            {tab === 'saved'
              ? 'No saved posts yet'
              : isOwnProfile
              ? 'You have not shared any posts yet'
              : `${creatorMeta.displayName} has no posts in this category`}
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {tab === 'saved'
              ? 'Bookmark posts in the Gallery to collect them here.'
              : isOwnProfile && isAdmin
              ? 'Upload a photo, video, audio clip, or PDF and publish it so everyone can view it in the Gallery.'
              : 'Check back later for new uploads.'}
          </p>
          {tab === 'saved' && onOpenGallery && (
            <button
              type="button"
              onClick={onOpenGallery}
              className="mt-2 inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0891B2] hover:bg-[#0E7490] rounded-lg"
            >
              <span>Browse Gallery</span>
            </button>
          )}
          {isOwnProfile && isAdmin && tab !== 'saved' && (
            <button
              type="button"
              onClick={() => {
                setComposerMode('upload');
                setDirectFile(null);
                setComposerOpen(true);
              }}
              className="mt-2 inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg"
            >
              <UploadCloud className="h-3.5 w-3.5" />
              <span>Upload & Post Media</span>
            </button>
          )}
        </div>
      ) : layout === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {displayedPosts.map((post) => (
            <ProfileGridTile
              key={post.id}
              post={post}
              engagement={getEngagement(post.id)}
              onSelect={() => setActivePostModal(post)}
            />
          ))}
        </div>
      ) : (
        <div className="max-w-xl mx-auto space-y-6">
          {displayedPosts.map((post) => (
            <ProfilePostCard
              key={post.id}
              post={post}
              viewer={viewerProfile}
              isAdmin={isAdmin}
              engagement={getEngagement(post.id)}
              onToggleLike={handleToggleLike}
              onToggleSave={handleToggleSave}
              onAddComment={handleAddComment}
              onDeleteComment={handleDeleteComment}
              onDeletePost={handleDeletePost}
              onReportPost={handleReportPost}
              onOpenTheater={(p) => setActivePostModal(p)}
            />
          ))}
        </div>
      )}

      {/* Theater Modal */}
      {activePostModal && (
        <div
          className="fixed inset-0 z-[80] bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={activePostModal.caption || activePostModal.fileName}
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
            <ProfilePostCard
              post={activePostModal}
              viewer={viewerProfile}
              isAdmin={isAdmin}
              engagement={getEngagement(activePostModal.id)}
              isTheater
              onToggleLike={handleToggleLike}
              onToggleSave={handleToggleSave}
              onAddComment={handleAddComment}
              onDeleteComment={handleDeleteComment}
              onDeletePost={handleDeletePost}
              onReportPost={handleReportPost}
            />
          </div>
        </div>
      )}

      {/* New Post Composer Modal (Admin Only) */}
      {composerOpen && isOwnProfile && isAdmin && (
        <div
          className="fixed inset-0 z-[85] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="profile-composer-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 id="profile-composer-title" className="text-base font-semibold text-slate-900">
                  Create New Post
                </h2>
                <p className="text-xs text-slate-500">
                  Published posts appear on your Profile and Visual Feed for everyone.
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

            <form onSubmit={handlePublishFromProfile} className="p-6 space-y-4">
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
                  onClick={() => setComposerMode('library')}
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
                    Select photo, video, audio, or PDF
                  </label>
                  <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 hover:border-[#D96B0F] bg-slate-50 px-4 py-6 text-center cursor-pointer transition-colors">
                    <input
                      type="file"
                      accept={ACCEPT_ATTRIBUTE}
                      onChange={(e) => {
                        const f = e.target.files?.[0] || null;
                        setDirectFile(f);
                      }}
                      className="sr-only"
                    />
                    <span className="text-xs font-semibold text-slate-800">
                      {directFile ? directFile.name : 'Click to pick a file from your device'}
                    </span>
                    <span className="text-[11px] text-slate-500 mt-1">
                      {directFile
                        ? formatBytes(directFile.size)
                        : 'Photos, videos, audio clips, and PDFs'}
                    </span>
                  </label>
                </div>
              ) : (
                <div>
                  <label htmlFor="profile-post-file" className="block text-xs font-medium text-slate-700 mb-1.5">
                    Select media from My Files
                  </label>
                  {readyFiles.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-300 p-4 text-center">
                      <p className="text-xs text-slate-500 mb-2">
                        You have no ready files yet. Switch to Upload New Media above.
                      </p>
                    </div>
                  ) : (
                    <select
                      id="profile-post-file"
                      value={selectedFileId}
                      onChange={(e) => setSelectedFileId(e.target.value)}
                      required
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
                    >
                      <option value="">Choose a file...</option>
                      {readyFiles.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name} ({f.mediaType} · {formatBytes(f.sizeBytes)})
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              <div>
                <label htmlFor="profile-post-caption" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Caption
                </label>
                <textarea
                  id="profile-post-caption"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  rows={3}
                  maxLength={800}
                  placeholder="Write a caption for your post..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
                />
              </div>

              <div>
                <label htmlFor="profile-post-tags" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Hashtags (optional)
                </label>
                <input
                  id="profile-post-tags"
                  type="text"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="photography nature studio"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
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

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setComposerOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    publishing ||
                    (composerMode === 'upload' ? !directFile : !selectedFileId || readyFiles.length === 0)
                  }
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg disabled:opacity-50"
                >
                  {publishing ? 'Publishing...' : 'Publish Post'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Fake Payment Modal */}
      {payModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-md clean-fade-in">
          <div className="w-full max-w-md rounded-3xl clay-card border border-white/70 p-6 shadow-2xl space-y-5 clean-fade-in">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <span>Checkout · ₹699</span>
                <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold shadow-xs">Simulated Test</span>
              </h3>
              <button
                type="button"
                onClick={() => setPayModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs text-slate-600">
              <div className="p-4 rounded-2xl bg-white/70 border border-slate-100 space-y-2 shadow-xs">
                <div className="flex justify-between font-bold text-slate-900 text-sm">
                  <span>Visual Vibes Lifetime Access</span>
                  <span>₹699.00</span>
                </div>
                <div className="flex justify-between text-[11px] text-slate-500 font-medium">
                  <span>Gallery Publishing + Unwatermarked Downloads</span>
                  <span>1-time fee</span>
                </div>
              </div>
              <p className="leading-relaxed">
                Clicking confirm will simulate payment processing and open your email client to notify admins (<strong className="text-slate-900">forgiveme0999@gmail.com, swayampandey099@gmail.com</strong>) for instant approval.
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPayModalOpen(false)}
                className="clay-btn clay-btn-surface px-4 py-2 text-xs font-semibold text-slate-700 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setPayModalOpen(false);
                  const mailtoLink = `mailto:forgiveme0999@gmail.com,swayampandey099@gmail.com?subject=Posting%20Access%20Payment%20Request%20-%20%E2%82%B9699%20(Order%20%23VV-699-${Math.floor(Math.random() * 90000 + 10000)})&body=Hi%20Admins,%0A%0AI%20have%20completed%20the%20fake%20payment%20of%20%E2%82%B9699%20for%20lifetime%20posting%20and%20unwatermarked%20download%20access%20on%20Visual%20Vibes.%0A%0AUser%20Email:%20${encodeURIComponent(viewerProfile.email)}%0AUser%20Name:%20${encodeURIComponent(viewerProfile.displayName)}%0AUID:%20${viewerProfile.uid}%0A%0APlease%20approve%20my%20account%20for%20posting%20access!`;
                  window.location.href = mailtoLink;
                  notify('Payment simulated! Verification email opened for admin approval.', 'success');
                }}
                className="clay-btn clay-btn-amber px-5 py-2.5 text-xs font-semibold text-white rounded-xl cursor-pointer shadow-md"
              >
                Confirm Payment of ₹699 & Request Approval
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
