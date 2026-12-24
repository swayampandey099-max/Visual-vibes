import { useCallback, useEffect, useState, type FormEvent } from 'react';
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
  MessageCircle,
  Plus,
  Rows3,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteServerFeedPost,
  publishToServerFeed,
  requestFeedStreamUrl,
} from '../lib/apiClient';
import {
  addPostComment,
  createFeedPost,
  createReport,
  deleteFeedPostDoc,
  deletePostComment,
  getPostLikeState,
  getPostSavedState,
  listFeedPosts,
  listPostComments,
  makeSafeId,
  togglePostLike,
  togglePostSave,
} from '../lib/firestoreService';
import { formatBytes } from '../shared/mediaConfig';
import type {
  FeedCommentItem,
  FeedPostItem,
  MediaFileItem,
  PublicProfileItem,
  UserProfile,
} from '../types/models';
import { ProtectedMediaStage } from './ProtectedMediaStage';
import { useToast } from './ToastProvider';

interface FeedViewProps {
  profile: UserProfile;
  userFiles: MediaFileItem[];
  preselectedFileId?: string | null;
  onClearPreselectedFile?: () => void;
  onOpenLibrary: () => void;
  onMessageCreator?: (creator: PublicProfileItem) => void;
}

interface PostEngagementState {
  likeCount: number;
  liked: boolean;
  saved: boolean;
  comments: FeedCommentItem[];
  commentsLoaded: boolean;
}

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

function FeedCard({
  post,
  currentUser,
  engagement,
  onToggleLike,
  onToggleSave,
  onLoadComments,
  onAddComment,
  onDeleteComment,
  onDeletePost,
  onReportPost,
  onMessageCreator,
}: {
  post: FeedPostItem;
  currentUser: UserProfile;
  engagement: PostEngagementState;
  onToggleLike: (post: FeedPostItem) => void;
  onToggleSave: (post: FeedPostItem) => void;
  onLoadComments: (postId: string) => void;
  onAddComment: (postId: string, body: string) => Promise<void>;
  onDeleteComment: (postId: string, commentId: string) => Promise<void>;
  onDeletePost: (post: FeedPostItem) => void;
  onReportPost: (post: FeedPostItem) => void;
  onMessageCreator?: (creator: PublicProfileItem) => void;
}) {
  const [streamUrl, setStreamUrl] = useState('');
  const [streamError, setStreamError] = useState('');
  const [showComments, setShowComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [burstKey, setBurstKey] = useState(0);

  useEffect(() => {
    let active = true;
    setStreamUrl('');
    setStreamError('');

    requestFeedStreamUrl(post.id)
      .then((res) => {
        if (active) setStreamUrl(res.url);
      })
      .catch((err) => {
        if (active) {
          setStreamError(err instanceof Error ? err.message : 'Protected preview unavailable.');
        }
      });

    return () => {
      active = false;
    };
  }, [post.id]);

  const isOwner = post.ownerId === currentUser.uid;
  const canDelete = isOwner || currentUser.role === 'admin';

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
    <article className="rounded-2xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {post.ownerPhotoURL ? (
            <img
              src={post.ownerPhotoURL}
              alt={post.ownerDisplayName}
              referrerPolicy="no-referrer"
              className="h-9 w-9 rounded-full object-cover ring-2 ring-[#D96B0F]/60 shrink-0"
            />
          ) : (
            <div className="h-9 w-9 rounded-full bg-[#0891B2]/20 text-[#0891B2] dark:text-[#22D3EE] text-sm font-bold flex items-center justify-center ring-2 ring-[#0891B2]/40 shrink-0">
              {post.ownerDisplayName.charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {post.ownerDisplayName}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
              {post.ownerHandle ? `@${post.ownerHandle} · ` : ''}
              {relativeTime(post.createdAt?.toMillis())}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-medium text-[#0891B2] dark:text-[#22D3EE]">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Protected</span>
          </span>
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
          <div className="py-16 px-6 text-center text-xs text-slate-400">{streamError}</div>
        )}
        {streamUrl && (
          <ProtectedMediaStage
            src={streamUrl}
            mediaType={post.mediaType}
            title={post.fileName}
            mimeType={post.mimeType}
            protectedView
            compact
            watermarkLabel={currentUser.email}
            onDoubleTapLike={handleDoubleTapLike}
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
            <p className="text-xs text-[#0891B2] dark:text-[#22D3EE]">
              {post.tags.map((t) => `#${t}`).join(' ')}
            </p>
          )}
          <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {post.mediaType.toUpperCase()} · {formatBytes(post.sizeBytes)} · Downloads disabled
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

export function FeedView({
  profile,
  userFiles,
  preselectedFileId,
  onClearPreselectedFile,
  onOpenLibrary,
  onMessageCreator,
}: FeedViewProps) {
  const { notify } = useToast();
  const [posts, setPosts] = useState<FeedPostItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [layout, setLayout] = useState<'feed' | 'grid'>('feed');
  const [engagementMap, setEngagementMap] = useState<Record<string, PostEngagementState>>({});
  const [activePostModal, setActivePostModal] = useState<FeedPostItem | null>(null);

  // Composer state
  const [composerOpen, setComposerOpen] = useState(false);
  const [selectedFileId, setSelectedFileId] = useState('');
  const [caption, setCaption] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [publishing, setPublishing] = useState(false);

  const readyFiles = userFiles.filter((f) => !f.isTrashed && f.status === 'ready');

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
    } catch {
      notify('Could not load feed', 'error');
    } finally {
      setLoading(false);
    }
  }, [profile.uid, notify]);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  // Auto-open composer when navigated from MediaLibraryView "Publish to Feed"
  useEffect(() => {
    if (preselectedFileId) {
      setSelectedFileId(preselectedFileId);
      setComposerOpen(true);
      onClearPreselectedFile?.();
    }
  }, [preselectedFileId, onClearPreselectedFile]);

  function getEngagement(postId: string): PostEngagementState {
    return (
      engagementMap[postId] || {
        likeCount: 0,
        liked: false,
        saved: false,
        comments: [],
        commentsLoaded: false,
      }
    );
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
      await togglePostLike(post.id, profile.uid, current.liked);
    } catch {
      setEngagementMap((prev) => ({ ...prev, [post.id]: current }));
      notify('Could not update like', 'error');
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
    } catch {
      setEngagementMap((prev) => ({ ...prev, [post.id]: current }));
      notify('Could not update bookmark', 'error');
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
      notify('Could not remove post', 'error', err instanceof Error ? err.message : undefined);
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
    } catch {
      notify('Could not submit report', 'error');
    }
  }

  async function handlePublish(e: FormEvent) {
    e.preventDefault();
    const target = readyFiles.find((f) => f.id === selectedFileId);
    if (!target) {
      notify('Choose a media file to publish', 'error');
      return;
    }
    setPublishing(true);
    try {
      const postId = makeSafeId('pst');
      await publishToServerFeed(postId, target.id);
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
        fileId: target.id,
        fileName: target.name,
        mediaType: target.mediaType,
        mimeType: target.mimeType,
        sizeBytes: target.sizeBytes,
        caption: caption.trim() || target.name,
        tags: parsedTags,
      });

      setComposerOpen(false);
      setSelectedFileId('');
      setCaption('');
      setTagsInput('');
      notify('Published to feed', 'success', 'Downloads are automatically disabled on feed posts.');
      await loadFeed();
    } catch (err) {
      notify('Could not publish post', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setPublishing(false);
    }
  }

  function MediaBadgeIcon({ type }: { type: FeedPostItem['mediaType'] }) {
    if (type === 'image') return <FileImage className="h-7 w-7 text-[#22D3EE]" />;
    if (type === 'video') return <FileVideo className="h-7 w-7 text-[#F59E0B]" />;
    if (type === 'audio') return <FileAudio className="h-7 w-7 text-emerald-400" />;
    return <FileText className="h-7 w-7 text-slate-300" />;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Visual Feed
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Streamed view-only community showcase with watermarking and download protection enabled.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="flex items-center border border-slate-200 dark:border-[#232D45] rounded-lg overflow-hidden bg-white dark:bg-[#111624]">
            <button
              type="button"
              onClick={() => setLayout('feed')}
              aria-label="Feed view"
              className={`p-2 ${
                layout === 'feed'
                  ? 'bg-slate-100 dark:bg-[#171E30] text-slate-900 dark:text-white'
                  : 'text-slate-500'
              }`}
            >
              <Rows3 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setLayout('grid')}
              aria-label="Explore grid view"
              className={`p-2 ${
                layout === 'grid'
                  ? 'bg-slate-100 dark:bg-[#171E30] text-slate-900 dark:text-white'
                  : 'text-slate-500'
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              if (readyFiles.length === 0) {
                notify('Upload a file first before posting to the feed', 'info');
                onOpenLibrary();
                return;
              }
              setSelectedFileId(readyFiles[0].id);
              setComposerOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Share to Feed</span>
          </button>
        </div>
      </div>

      {/* Stories / Highlights Strip */}
      <div className="flex items-center gap-4 overflow-x-auto pb-2">
        <button
          type="button"
          onClick={() => {
            if (readyFiles.length === 0) {
              onOpenLibrary();
              return;
            }
            setSelectedFileId(readyFiles[0].id);
            setComposerOpen(true);
          }}
          className="flex flex-col items-center gap-1.5 shrink-0 group"
        >
          <div className="h-14 w-14 rounded-full border-2 border-dashed border-[#D96B0F] flex items-center justify-center bg-[#D96B0F]/5 group-hover:bg-[#D96B0F]/15 transition-colors">
            <Plus className="h-5 w-5 text-[#D96B0F]" />
          </div>
          <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
            New Post
          </span>
        </button>

        {posts.slice(0, 12).map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setActivePostModal(p)}
            className="flex flex-col items-center gap-1.5 shrink-0 w-16 group"
          >
            <div className="h-14 w-14 rounded-full p-[2px] bg-gradient-to-tr from-[#D96B0F] to-[#22D3EE]">
              <div className="h-full w-full rounded-full bg-white dark:bg-[#0B0E17] flex items-center justify-center overflow-hidden">
                {p.ownerPhotoURL ? (
                  <img
                    src={p.ownerPhotoURL}
                    alt={p.ownerDisplayName}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="text-sm font-bold text-[#0891B2] dark:text-[#22D3EE]">
                    {p.ownerDisplayName.charAt(0).toUpperCase()}
                  </span>
                )}
              </div>
            </div>
            <span className="text-[11px] text-slate-600 dark:text-slate-400 truncate w-full text-center">
              {p.ownerDisplayName.split(' ')[0]}
            </span>
          </button>
        ))}
      </div>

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
        <div className="rounded-2xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] py-16 px-6 text-center">
          <Compass className="h-9 w-9 text-[#0891B2] dark:text-[#22D3EE] mx-auto mb-3" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Be the first to share on Visual Feed
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-5 max-w-md mx-auto">
            Publish photos, videos, audio clips, or PDFs directly from your library. Every feed post uses protected streaming with downloads turned off.
          </p>
          <button
            type="button"
            onClick={() => {
              if (readyFiles.length === 0) onOpenLibrary();
              else {
                setSelectedFileId(readyFiles[0].id);
                setComposerOpen(true);
              }
            }}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg"
          >
            {readyFiles.length === 0 ? 'Go to My Files' : 'Publish First Post'}
          </button>
        </div>
      ) : layout === 'feed' ? (
        <div className="max-w-xl mx-auto space-y-6">
          {posts.map((post) => (
            <FeedCard
              key={post.id}
              post={post}
              currentUser={profile}
              engagement={getEngagement(post.id)}
              onToggleLike={handleToggleLike}
              onToggleSave={handleToggleSave}
              onLoadComments={handleLoadComments}
              onAddComment={handleAddComment}
              onDeleteComment={handleDeleteComment}
              onDeletePost={handleDeletePost}
              onReportPost={handleReportPost}
              onMessageCreator={onMessageCreator}
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {posts.map((post) => {
            const eng = getEngagement(post.id);
            return (
              <button
                key={post.id}
                type="button"
                onClick={() => setActivePostModal(post)}
                className="group relative aspect-square rounded-xl border border-slate-200 dark:border-[#232D45] bg-[#111624] overflow-hidden text-left flex flex-col items-center justify-center p-5 hover:border-[#0891B2] transition-colors"
              >
                <MediaBadgeIcon type={post.mediaType} />
                <p className="text-sm font-semibold text-white mt-3 text-center line-clamp-2">
                  {post.caption || post.fileName}
                </p>
                <p className="text-xs text-slate-400 mt-1">{post.ownerDisplayName}</p>
                <div className="mt-4 flex items-center gap-4 text-xs text-slate-300 tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <Heart className={`h-3.5 w-3.5 ${eng.liked ? 'fill-rose-500 text-rose-500' : ''}`} />
                    {eng.likeCount}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MessageCircle className="h-3.5 w-3.5" />
                    {eng.comments.length}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Modal preview for Explore grid / Story click */}
      {activePostModal && (
        <div
          className="fixed inset-0 z-[80] bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="relative w-full max-w-xl max-h-[92vh] overflow-y-auto">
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
              engagement={getEngagement(activePostModal.id)}
              onToggleLike={handleToggleLike}
              onToggleSave={handleToggleSave}
              onLoadComments={handleLoadComments}
              onAddComment={handleAddComment}
              onDeleteComment={handleDeleteComment}
              onDeletePost={handleDeletePost}
              onReportPost={handleReportPost}
              onMessageCreator={onMessageCreator}
            />
          </div>
        </div>
      )}

      {/* Publish to Feed Composer */}
      {composerOpen && (
        <div
          className="fixed inset-0 z-[85] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="feed-composer-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-[#232D45] flex items-center justify-between">
              <div>
                <h2 id="feed-composer-title" className="text-base font-semibold">
                  Publish to Visual Feed
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Feed posts are always protected view-only (downloads disabled).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                aria-label="Close composer"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handlePublish} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Select media from your library
                </label>
                <select
                  value={selectedFileId}
                  onChange={(e) => setSelectedFileId(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 dark:border-[#232D45] bg-white dark:bg-[#0B0E17] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
                >
                  {readyFiles.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.mediaType.toUpperCase()} · {formatBytes(f.sizeBytes)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Caption
                </label>
                <textarea
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  rows={3}
                  maxLength={800}
                  placeholder="Share the story behind this visual..."
                  className="w-full rounded-lg border border-slate-300 dark:border-[#232D45] bg-white dark:bg-[#0B0E17] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#0891B2] resize-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Tags (optional, comma separated)
                </label>
                <input
                  type="text"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="photography, cinema, dusk"
                  className="w-full rounded-lg border border-slate-300 dark:border-[#232D45] bg-white dark:bg-[#0B0E17] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setComposerOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#171E30] rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={publishing || !selectedFileId}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg disabled:opacity-60"
                >
                  {publishing ? 'Publishing...' : 'Publish Protected Post'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
