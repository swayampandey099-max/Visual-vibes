import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { getRedirectResult, onAuthStateChanged, signOut, type User as FirebaseAuthUser } from 'firebase/auth';
import {
  Bell,
  BookOpen,
  Briefcase,
  Compass,
  FolderOpen,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Search,
  Settings,
  Share2,
  Shield,
  ShoppingBag,
  Sparkles,
  Star,
  Trash2,
  Undo2,
  UploadCloud,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  deleteServerMediaBinary,
  requestSignedMediaUrl,
  uploadFileChunked,
  UploadPausedError,
} from './lib/apiClient';
import { auth } from './lib/firebase';
import {
  adjustUserStorageUsed,
  createAuditLog,
  createFolder,
  createNotification,
  deleteFolderDoc,
  deleteMediaFileDoc,
  deleteUserAccountDocs,
  ensureUserProfile,
  getPlatformSettings,
  getReadableErrorMessage,
  listFolders,
  listMyAuditLogs,
  listMyOutgoingShares,
  listMySharedLinks,
  listNotifications,
  listSharedWithMe,
  listUploadJobs,
  listUserMediaFiles,
  listUserSessions,
  markNotificationRead,
  recordUploadJob,
  recordUserSession,
  renameFolder,
  saveUploadedMediaFile,
  subscribeConversations,
  updateMediaFile,
} from './services/database';
import {
  isAdminEmail,
  DEFAULT_MAX_FILE_SIZE_BYTES,
  formatBytes,
} from './shared/mediaConfig';
import type {
  ActiveUploadTask,
  AppView,
  AuditLogItem,
  DirectConversationItem,
  FolderItem,
  MediaFileItem,
  NotificationItem,
  PublicProfileItem,
  SharedLinkItem,
  SharingPermissionItem,
  UploadJobItem,
  UserProfile,
  UserSessionItem,
} from './types/models';
import { AuthView } from './components/AuthView';
import { BrandLogo } from './components/BrandLogo';
import { CommandPalette } from './components/CommandPalette';
import { ConfirmDialog } from './components/ConfirmDialog';
import { DashboardOverview } from './components/DashboardOverview';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FrequentTasksBar } from './components/FrequentTasksBar';
import { LandingPage } from './components/LandingPage';
import { MediaLibraryView } from './components/MediaLibraryView';
import { MediaViewerModal } from './components/MediaViewerModal';
import { PublicShareView } from './components/PublicShareView';
import { ShareModal } from './components/ShareModal';
import { permissionToMediaStub } from './components/SharedView';
import { ToastProvider, useToast } from './components/ToastProvider';
import { recordFrequentTask } from './lib/clientCache';
import {
  fetchCreativeServices,
  fetchEbooks,
  fetchMarketplaceProducts,
  fetchShowcaseItems,
  fetchStories,
} from './lib/marketplaceClient';

// Route-level code splitting for faster initial bundle load
const AdminDashboardView = lazy(() =>
  import('./components/AdminDashboardView').then((m) => ({ default: m.AdminDashboardView }))
);
const FeedView = lazy(() =>
  import('./components/FeedView').then((m) => ({ default: m.FeedView }))
);
const MessagesView = lazy(() =>
  import('./components/MessagesView').then((m) => ({ default: m.MessagesView }))
);
const ProfileView = lazy(() =>
  import('./components/ProfileView').then((m) => ({ default: m.ProfileView }))
);
const HelpSupportView = lazy(() =>
  import('./components/HelpSupportView').then((m) => ({ default: m.HelpSupportView }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const SharedView = lazy(() =>
  import('./components/SharedView').then((m) => ({ default: m.SharedView }))
);
const UploadManagerPanel = lazy(() =>
  import('./components/UploadManagerPanel').then((m) => ({ default: m.UploadManagerPanel }))
);
const StoriesView = lazy(() =>
  import('./components/StoriesView').then((m) => ({ default: m.StoriesView }))
);
const EbooksView = lazy(() =>
  import('./components/EbooksView').then((m) => ({ default: m.EbooksView }))
);
const MarketplaceView = lazy(() =>
  import('./components/MarketplaceView').then((m) => ({ default: m.MarketplaceView }))
);
const WorkWithUsView = lazy(() =>
  import('./components/WorkWithUsView').then((m) => ({ default: m.WorkWithUsView }))
);

const prefetchedViews = new Set<AppView>();

function prefetchView(view: AppView): void {
  if (prefetchedViews.has(view)) return;
  prefetchedViews.add(view);
  switch (view) {
    case 'stories':
      void import('./components/StoriesView');
      void fetchStories().catch(() => undefined);
      break;
    case 'ebooks':
      void import('./components/EbooksView');
      void fetchEbooks().catch(() => undefined);
      break;
    case 'marketplace':
      void import('./components/MarketplaceView');
      void fetchMarketplaceProducts().catch(() => undefined);
      break;
    case 'work':
      void import('./components/WorkWithUsView');
      void fetchCreativeServices().catch(() => undefined);
      void fetchShowcaseItems().catch(() => undefined);
      break;
    case 'feed':
      void import('./components/FeedView');
      break;
    case 'messages':
      void import('./components/MessagesView');
      break;
    case 'profile':
      void import('./components/ProfileView');
      break;
    case 'uploads':
      void import('./components/UploadManagerPanel');
      break;
    case 'admin':
      void import('./components/AdminDashboardView');
      break;
    case 'settings':
      void import('./components/SettingsView');
      break;
    case 'help':
      void import('./components/HelpSupportView');
      break;
    case 'shared':
      void import('./components/SharedView');
      break;
    default:
      break;
  }
}

const ACTIVE_VIEW_STORAGE_KEY = 'vv_active_view';
const VALID_VIEWS: AppView[] = [
  'overview',
  'feed',
  'stories',
  'ebooks',
  'marketplace',
  'work',
  'profile',
  'messages',
  'files',
  'recent',
  'shared',
  'favourites',
  'trash',
  'uploads',
  'settings',
  'help',
  'admin',
];

const ADMIN_ONLY_VIEWS: AppView[] = [
  'overview',
  'uploads',
  'files',
  'recent',
  'shared',
  'favourites',
  'trash',
  'admin',
];

function getInitialActiveView(): AppView {
  try {
    const saved = localStorage.getItem(ACTIVE_VIEW_STORAGE_KEY) as AppView | null;
    if (saved && VALID_VIEWS.includes(saved)) return saved;
  } catch {
    // ignore storage errors
  }
  return 'feed';
}

function readCachedProfile(uid: string): UserProfile | null {
  try {
    const raw = localStorage.getItem(`vv_profile_${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserProfile;
    return parsed && parsed.uid === uid ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedProfile(profile: UserProfile): void {
  try {
    const safeSnapshot: UserProfile = {
      uid: profile.uid,
      email: profile.email,
      displayName: profile.displayName,
      handle: profile.handle,
      photoURL: profile.photoURL,
      role: profile.role,
      status: profile.status,
      storageQuotaBytes: profile.storageQuotaBytes,
      storageUsedBytes: profile.storageUsedBytes,
      theme: 'light',
      twoFactorEnabled: profile.twoFactorEnabled,
      notificationPrefs: profile.notificationPrefs,
    };
    localStorage.setItem(`vv_profile_${profile.uid}`, JSON.stringify(safeSnapshot));
  } catch {
    // ignore storage errors
  }
}

function clearCachedSessionStorage(uid?: string | null): void {
  try {
    localStorage.removeItem(ACTIVE_VIEW_STORAGE_KEY);
    if (uid) {
      localStorage.removeItem(`vv_profile_${uid}`);
    }
  } catch {
    // ignore
  }
}

function getShareTokenFromPath(): string | null {
  const match = window.location.pathname.match(/^\/share\/([a-zA-Z0-9_-]+)$/);
  return match ? match[1] : null;
}

function WorkspaceApp() {
  const { notify } = useToast();
  const [shareToken, setShareToken] = useState<string | null>(() => getShareTokenFromPath());
  const [authScreen, setAuthScreen] = useState<'none' | 'signin' | 'register'>('none');
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<FirebaseAuthUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileError, setProfileError] = useState('');

  const [activeView, setActiveView] = useState<AppView>(getInitialActiveView);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  // Domain data state
  const [files, setFiles] = useState<MediaFileItem[]>([]);
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [sharedLinks, setSharedLinks] = useState<SharedLinkItem[]>([]);
  const [outgoingShares, setOutgoingShares] = useState<SharingPermissionItem[]>([]);
  const [sharedWithMe, setSharedWithMe] = useState<SharingPermissionItem[]>([]);
  const [uploadJobs, setUploadJobs] = useState<UploadJobItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [sessions, setSessions] = useState<UserSessionItem[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [maxFileSizeBytes, setMaxFileSizeBytes] = useState(DEFAULT_MAX_FILE_SIZE_BYTES);
  const [dataLoading, setDataLoading] = useState(false);

  // Interactive UI state
  const [currentFolderId, setCurrentFolderId] = useState('');
  const [uploadFolderId, setUploadFolderId] = useState('');
  const [uploadTasks, setUploadTasks] = useState<ActiveUploadTask[]>([]);
  const [previewState, setPreviewState] = useState<{
    file: MediaFileItem;
    list: MediaFileItem[];
    canManage: boolean;
  } | null>(null);
  const [shareModalFile, setShareModalFile] = useState<MediaFileItem | null>(null);
  const [feedPreselectFileId, setFeedPreselectFileId] = useState<string | null>(null);
  const [viewingProfileCreator, setViewingProfileCreator] = useState<PublicProfileItem | null>(null);
  const [conversations, setConversations] = useState<DirectConversationItem[]>([]);
  const [dmRecipient, setDmRecipient] = useState<PublicProfileItem | null>(null);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [newFolderSignal, setNewFolderSignal] = useState(0);
  const [undoBanner, setUndoBanner] = useState<{ label: string; onUndo: () => Promise<void> } | null>(null);
  const [permanentDeleteTarget, setPermanentDeleteTarget] = useState<MediaFileItem[] | null>(null);
  const [deletingPermanent, setDeletingPermanent] = useState(false);

  const sessionRecordedRef = useRef<string | null>(null);
  const pausedIdsRef = useRef<Set<string>>(new Set());
  const filesRef = useRef<MediaFileItem[]>([]);
  const undoTimerRef = useRef<number | null>(null);

  const isAdmin =
    Boolean(authUser?.emailVerified) && isAdminEmail(authUser?.email);

  useEffect(() => {
    filesRef.current = files;
  }, [files]);

  useEffect(() => {
    if (authReady && authUser && !isAdmin && ADMIN_ONLY_VIEWS.includes(activeView)) {
      setActiveView('feed');
    }
  }, [authReady, authUser, isAdmin, activeView]);

  const showUndo = useCallback((label: string, onUndo: () => Promise<void>) => {
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    setUndoBanner({ label, onUndo });
    undoTimerRef.current = window.setTimeout(() => setUndoBanner(null), 7000);
  }, []);

  // Global Ctrl+K / Cmd+K shortcut for Command Palette
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((open) => !open);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Ensure light-only appearance
  useEffect(() => {
    document.documentElement.classList.remove('dark');
    localStorage.removeItem('vv_theme');
  }, []);

  // Listen to popstate for /share/:token navigation
  useEffect(() => {
    const onPop = () => setShareToken(getShareTokenFromPath());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Persist current view and track frequent task usage for quick-action ordering
  useEffect(() => {
    if (!authUser) return;
    try {
      localStorage.setItem(ACTIVE_VIEW_STORAGE_KEY, activeView);
    } catch {
      // ignore
    }
    recordFrequentTask(activeView);
  }, [authUser, activeView]);

  // Warm the most common lazy chunks during browser idle time for zero-lag switching
  useEffect(() => {
    if (!authUser) return;
    const warm = () => {
      prefetchView('stories');
      prefetchView('ebooks');
      prefetchView('work');
      prefetchView('marketplace');
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(warm, { timeout: 2500 });
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(warm, 1200);
    return () => window.clearTimeout(timer);
  }, [authUser]);

  const hydrateUserProfile = useCallback(async (user: FirebaseAuthUser) => {
    setProfileError('');
    try {
      const p = await ensureUserProfile(user);
      setProfile(p);
      writeCachedProfile(p);
      setAuthScreen('none');
      if (sessionRecordedRef.current !== user.uid) {
        sessionRecordedRef.current = user.uid;
        const sessId = await recordUserSession(user.uid).catch(() => null);
        if (sessId) setCurrentSessionId(sessId);
      }
    } catch (err) {
      const cached = readCachedProfile(user.uid);
      if (cached) {
        setProfile(cached);
        setAuthScreen('none');
        return;
      }
      console.error('Failed to load user profile:', err);
      setProfileError(getReadableErrorMessage(err, 'Could not connect to your account profile.'));
    }
  }, []);

  // Auth listener (+ resolve any redirect sign-in fallback and wait for persistent state)
  useEffect(() => {
    let active = true;
    let unsub: (() => void) | undefined;

    void getRedirectResult(auth).catch((err) => {
      const readable = getReadableErrorMessage(err, 'Google Sign-In could not complete.');
      console.warn('Redirect sign-in check:', err?.code || err?.message);
      notify('Sign-in failed', 'error', readable);
    });

    const bootAuth = async () => {
      try {
        await auth.authStateReady();
      } catch {
        // Proceed with listener even if authStateReady rejects
      }
      if (!active) return;

      unsub = onAuthStateChanged(auth, async (user) => {
        if (!active) return;
        setAuthUser(user);
        if (user) {
          const cached = readCachedProfile(user.uid);
          if (cached) {
            setProfile((prev) => prev || cached);
          }
          await hydrateUserProfile(user);
        } else {
          setProfile(null);
          setProfileError('');
          setFiles([]);
          setFolders([]);
          setSharedLinks([]);
          setOutgoingShares([]);
          setSharedWithMe([]);
          setUploadJobs([]);
          setNotifications([]);
          setAuditLogs([]);
          setSessions([]);
          setConversations([]);
          setViewingProfileCreator(null);
          sessionRecordedRef.current = null;
        }
        if (active) setAuthReady(true);
      });
    };

    void bootAuth();

    return () => {
      active = false;
      unsub?.();
    };
  }, [notify, hydrateUserProfile]);

  const refreshWorkspace = useCallback(async () => {
    if (!authUser || !profile) return;
    setDataLoading(true);
    try {
      const [latestProfile, f, fld, lnk, out, inc, jobs, ntfs, logs, sess, cfg] = await Promise.all([
        ensureUserProfile(authUser).catch(() => profile),
        isAdmin ? listUserMediaFiles(authUser.uid) : Promise.resolve([]),
        isAdmin ? listFolders(authUser.uid) : Promise.resolve([]),
        isAdmin ? listMySharedLinks(authUser.uid) : Promise.resolve([]),
        isAdmin ? listMyOutgoingShares(authUser.uid) : Promise.resolve([]),
        isAdmin && authUser.email ? listSharedWithMe(authUser.email) : Promise.resolve([]),
        isAdmin ? listUploadJobs(authUser.uid) : Promise.resolve([]),
        listNotifications(authUser.uid),
        listMyAuditLogs(authUser.uid),
        listUserSessions(authUser.uid),
        getPlatformSettings(),
      ]);
      setProfile(latestProfile);
      writeCachedProfile(latestProfile);
      filesRef.current = f;
      setFiles(f);
      setFolders(fld);
      setSharedLinks(lnk);
      setOutgoingShares(out);
      setSharedWithMe(inc);
      setUploadJobs(jobs);
      setNotifications(ntfs);
      setAuditLogs(logs);
      setSessions(sess);
      setMaxFileSizeBytes(Math.max(cfg.maxFileSizeBytes, DEFAULT_MAX_FILE_SIZE_BYTES));
    } catch (err) {
      console.error('Workspace load error:', err);
      notify('Could not refresh workspace', 'error', getReadableErrorMessage(err));
    } finally {
      setDataLoading(false);
    }
  }, [authUser, profile, isAdmin, notify]);

  useEffect(() => {
    if (authReady && authUser && profile && !shareToken) {
      void refreshWorkspace();
    }
  }, [authReady, authUser, profile?.uid, shareToken]); // eslint-disable-line react-hooks/exhaustive-deps

  // Real-time direct message conversations subscription (for inbox & live unread badge)
  useEffect(() => {
    if (!authReady || !authUser || !profile || shareToken) return;
    const unsub = subscribeConversations(authUser.uid, (list) => {
      setConversations(list);
    });
    return unsub;
  }, [authReady, authUser, profile, shareToken]);

  // Upload runner (admin only, unlimited size)
  const runUploadTask = useCallback(
    async (task: ActiveUploadTask) => {
      if (!authUser || !profile) return;
      if (!isAdmin) {
        notify('Admin access required', 'error', 'Only administrators can upload media.');
        return;
      }
      const controller = new AbortController();
      setUploadTasks((prev) =>
        prev.map((t) =>
          t.localId === task.localId
            ? { ...t, status: 'uploading', error: undefined, progress: 2, abortController: controller }
            : t
        )
      );

      try {
        const resumeState =
          task.uploadId && task.chunkSizeBytes && task.totalChunks !== undefined && task.nextChunkIndex !== undefined
            ? {
                uploadId: task.uploadId,
                chunkSizeBytes: task.chunkSizeBytes,
                totalChunks: task.totalChunks,
                nextChunkIndex: task.nextChunkIndex,
              }
            : undefined;

        const result = await uploadFileChunked({
          file: task.file,
          signal: controller.signal,
          isPaused: () => pausedIdsRef.current.has(task.localId),
          resumeState,
          onInit: (info) => {
            setUploadTasks((prev) =>
              prev.map((t) =>
                t.localId === task.localId
                  ? {
                      ...t,
                      uploadId: info.uploadId,
                      chunkSizeBytes: info.chunkSizeBytes,
                      totalChunks: info.totalChunks,
                      nextChunkIndex: 0,
                    }
                  : t
              )
            );
          },
          onProgress: (bytesUploaded, status, nextChunkIndex) => {
            const pct = Math.min(99, Math.round((bytesUploaded / Math.max(1, task.sizeBytes)) * 100));
            setUploadTasks((prev) =>
              prev.map((t) =>
                t.localId === task.localId
                  ? { ...t, bytesUploaded, progress: pct, status, nextChunkIndex }
                  : t
              )
            );
          },
        });

        await saveUploadedMediaFile({
          fileId: result.fileId,
          ownerId: authUser.uid,
          name: result.fileName,
          originalName: result.originalName,
          mimeType: result.mimeType,
          extension: result.extension,
          mediaType: result.mediaType,
          sizeBytes: result.sizeBytes,
          sha256: result.sha256,
          storageKey: result.storageKey,
          folderId: task.folderId || undefined,
        });

        const latestUsed = filesRef.current
          .filter((f) => !f.isTrashed && f.id !== result.fileId)
          .reduce((s, f) => s + f.sizeBytes, 0);
        const newTotalUsed = latestUsed + result.sizeBytes;
        await adjustUserStorageUsed(authUser.uid, newTotalUsed);
        await recordUploadJob({
          ownerId: authUser.uid,
          fileId: result.fileId,
          fileName: result.fileName,
          mimeType: result.mimeType,
          sizeBytes: result.sizeBytes,
          bytesUploaded: result.sizeBytes,
          status: 'ready',
        });
        await createNotification({
          ownerId: authUser.uid,
          type: 'upload',
          title: 'Upload ready',
          message: result.isDuplicate
            ? `${result.fileName} uploaded (a matching file already exists: ${result.duplicateFileName}).`
            : `${result.fileName} (${formatBytes(result.sizeBytes)}) is ready in your library.`,
          relatedFileId: result.fileId,
        });
        await createAuditLog({
          actorId: authUser.uid,
          actorEmail: profile.email,
          action: 'media.uploaded',
          resourceType: 'mediaFile',
          resourceId: result.fileId,
          summary: `Uploaded "${result.fileName}" (${formatBytes(result.sizeBytes)})`,
          severity: 'info',
        });

        setUploadTasks((prev) =>
          prev.map((t) =>
            t.localId === task.localId
              ? {
                  ...t,
                  status: 'ready',
                  progress: 100,
                  bytesUploaded: result.sizeBytes,
                  isDuplicate: result.isDuplicate,
                }
              : t
          )
        );
        notify('Upload complete', 'success', result.fileName);
        await refreshWorkspace();
      } catch (err) {
        if (err instanceof UploadPausedError) {
          setUploadTasks((prev) =>
            prev.map((t) =>
              t.localId === task.localId
                ? {
                    ...t,
                    status: 'paused',
                    uploadId: err.uploadId,
                    chunkSizeBytes: err.chunkSizeBytes,
                    totalChunks: err.totalChunks,
                    nextChunkIndex: err.nextChunkIndex,
                    bytesUploaded: err.bytesUploaded,
                    progress: Math.min(99, Math.round((err.bytesUploaded / Math.max(1, t.sizeBytes)) * 100)),
                    error: undefined,
                  }
                : t
            )
          );
          return;
        }
        const msg = getReadableErrorMessage(err, 'Upload failed.');
        const isQuarantined = msg.toLowerCase().includes('quarantined');
        setUploadTasks((prev) =>
          prev.map((t) =>
            t.localId === task.localId
              ? {
                  ...t,
                  status: isQuarantined ? 'quarantined' : 'failed',
                  error: msg,
                }
              : t
          )
        );
        await recordUploadJob({
          ownerId: authUser.uid,
          fileName: task.fileName,
          mimeType: task.file.type || 'application/octet-stream',
          sizeBytes: task.sizeBytes,
          bytesUploaded: 0,
          status: isQuarantined ? 'quarantined' : 'failed',
          errorMessage: msg,
        }).catch(() => undefined);
        notify(isQuarantined ? 'File blocked' : 'Upload failed', 'error', msg);
        void refreshWorkspace();
      }
    },
    [authUser, profile, isAdmin, notify, refreshWorkspace]
  );

  function enqueueFiles(fileList: File[]) {
    if (!isAdmin) {
      notify('Admin access required', 'error', 'Only administrators can upload media.');
      return;
    }
    const targetFolderId = uploadFolderId || undefined;
    const newTasks: ActiveUploadTask[] = fileList.map((file) => ({
      localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      file,
      fileName: file.name,
      folderId: targetFolderId,
      sizeBytes: file.size,
      bytesUploaded: 0,
      progress: 0,
      status: 'pending',
    }));
    setUploadTasks((prev) => [...newTasks, ...prev]);
    newTasks.forEach((t) => {
      void runUploadTask(t);
    });
  }

  function handlePauseUpload(localId: string) {
    pausedIdsRef.current.add(localId);
    setUploadTasks((prev) =>
      prev.map((t) => (t.localId === localId ? { ...t, status: 'paused' } : t))
    );
  }

  function handleResumeUpload(localId: string) {
    pausedIdsRef.current.delete(localId);
    const task = uploadTasks.find((t) => t.localId === localId);
    if (task) void runUploadTask(task);
  }

  function handleCancelUpload(localId: string) {
    pausedIdsRef.current.delete(localId);
    const task = uploadTasks.find((t) => t.localId === localId);
    task?.abortController?.abort();
    setUploadTasks((prev) =>
      prev.map((t) =>
        t.localId === localId ? { ...t, status: 'failed', error: 'Cancelled by user.' } : t
      )
    );
  }

  function handleRetryUpload(localId: string) {
    pausedIdsRef.current.delete(localId);
    const task = uploadTasks.find((t) => t.localId === localId);
    if (task) void runUploadTask(task);
  }

  // Public share route takes priority over landing/auth
  if (shareToken) {
    return (
      <PublicShareView
        token={shareToken}
        onGoHome={() => {
          window.history.pushState({}, '', '/');
          setShareToken(null);
        }}
      />
    );
  }

  async function handleSignOut() {
    clearCachedSessionStorage(authUser?.uid);
    setViewingProfileCreator(null);
    setActiveView('feed');
    await signOut(auth);
  }

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC]">
        <BrandLogo size="lg" />
      </div>
    );
  }

  if (!authUser) {
    if (authScreen !== 'none') {
      return (
        <AuthView
          initialMode={authScreen}
          onBack={() => setAuthScreen('none')}
          onSuccess={() => setAuthScreen('none')}
        />
      );
    }
    return (
      <LandingPage
        onGetStarted={() => setAuthScreen('register')}
        onSignIn={() => setAuthScreen('signin')}
      />
    );
  }

  if (!profile) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] p-6">
        <div className="max-w-md w-full rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <BrandLogo size="md" showWordmark={false} className="mb-4" />
          <h1 className="text-lg font-bold text-slate-900 mb-2">
            {profileError ? 'Could not load your profile' : 'Restoring your session...'}
          </h1>
          <p className="text-xs text-slate-600 mb-6">
            {profileError || 'Please wait while we reconnect your account.'}
          </p>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void hydrateUserProfile(authUser)}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Account suspended gate
  if (profile.status === 'suspended') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] p-6">
        <div className="max-w-md w-full rounded-2xl border border-rose-200 bg-white p-8 text-center">
          <BrandLogo size="md" showWordmark={false} className="mb-4" />
          <h1 className="text-xl font-bold mb-2">Account suspended</h1>
          <p className="text-sm text-slate-600 mb-6">
            This account has been suspended by a platform administrator. Contact support if you believe this is an error.
          </p>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="px-5 py-2.5 text-sm font-medium text-white bg-slate-800 hover:bg-slate-900 rounded-lg"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  const usedBytes = files.filter((f) => !f.isTrashed).reduce((acc, f) => acc + f.sizeBytes, 0);
  const unreadNotifs = notifications.filter((n) => !n.isRead).length;
  const currentView: AppView =
    !isAdmin && ADMIN_ONLY_VIEWS.includes(activeView) ? 'feed' : activeView;

  async function handleDownloadFile(file: MediaFileItem) {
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
      notify('Download failed', 'error', getReadableErrorMessage(err));
    }
  }

  async function handlePermanentDeleteConfirm() {
    if (!permanentDeleteTarget || !authUser) return;
    setDeletingPermanent(true);
    try {
      for (const file of permanentDeleteTarget) {
        await deleteServerMediaBinary(file.id);
        await deleteMediaFileDoc(file.id);
      }
      const deletedIds = new Set(permanentDeleteTarget.map((f) => f.id));
      const newUsed = files
        .filter((f) => !f.isTrashed && !deletedIds.has(f.id))
        .reduce((s, f) => s + f.sizeBytes, 0);
      await adjustUserStorageUsed(authUser.uid, newUsed);
      notify('Files permanently deleted', 'success');
      setPermanentDeleteTarget(null);
      await refreshWorkspace();
    } catch (err) {
      notify('Could not delete files', 'error', getReadableErrorMessage(err));
    } finally {
      setDeletingPermanent(false);
    }
  }

  async function handleDeleteAccount() {
    if (!authUser) return;
    for (const f of files) {
      await deleteServerMediaBinary(f.id).catch(() => undefined);
      await deleteMediaFileDoc(f.id).catch(() => undefined);
    }
    await deleteUserAccountDocs(authUser.uid);
    await handleSignOut();
  }

  const unreadMessagesCount = conversations.reduce((sum, c) => {
    const unread = c.userAId === authUser.uid ? c.userAUnreadCount : c.userBUnreadCount;
    return sum + (unread || 0);
  }, 0);

  const navItems: { id: AppView; label: string; icon: typeof LayoutDashboard; badge?: number }[] = isAdmin
    ? [
        { id: 'feed', label: 'Watch & Feed', icon: Compass },
        { id: 'stories', label: 'Stories', icon: Sparkles },
        { id: 'ebooks', label: 'E-Books', icon: BookOpen },
        { id: 'work', label: 'Client Work', icon: Briefcase },
        { id: 'marketplace', label: 'Store', icon: ShoppingBag },
        { id: 'uploads', label: 'Uploads', icon: UploadCloud },
        { id: 'files', label: 'Library', icon: FolderOpen },
        { id: 'overview', label: 'Dashboard', icon: LayoutDashboard },
        { id: 'shared', label: 'Shared', icon: Share2 },
        { id: 'favourites', label: 'Favourites', icon: Star },
        { id: 'messages', label: 'Messages', icon: MessageSquare, badge: unreadMessagesCount },
        { id: 'profile', label: 'Profile', icon: UserIcon },
        { id: 'admin', label: 'Admin', icon: Shield },
        { id: 'trash', label: 'Trash', icon: Trash2 },
        { id: 'settings', label: 'Settings', icon: Settings },
        { id: 'help', label: 'Support', icon: HelpCircle },
      ]
    : [
        { id: 'feed', label: 'Watch & Feed', icon: Compass },
        { id: 'stories', label: 'Stories', icon: Sparkles },
        { id: 'ebooks', label: 'E-Books', icon: BookOpen },
        { id: 'work', label: 'Client Work', icon: Briefcase },
        { id: 'marketplace', label: 'Store', icon: ShoppingBag },
        { id: 'messages', label: 'Messages', icon: MessageSquare, badge: unreadMessagesCount },
        { id: 'profile', label: 'Profile', icon: UserIcon },
        { id: 'settings', label: 'Settings', icon: Settings },
        { id: 'help', label: 'Support', icon: HelpCircle },
      ];

  const mobileTabs: { id: AppView; label: string; icon: typeof LayoutDashboard; badge?: number }[] = isAdmin
    ? [
        { id: 'feed', label: 'Feed', icon: Compass },
        { id: 'stories', label: 'Stories', icon: Sparkles },
        { id: 'ebooks', label: 'Books', icon: BookOpen },
        { id: 'uploads', label: 'Upload', icon: UploadCloud },
        { id: 'work', label: 'Work', icon: Briefcase },
      ]
    : [
        { id: 'feed', label: 'Feed', icon: Compass },
        { id: 'stories', label: 'Stories', icon: Sparkles },
        { id: 'ebooks', label: 'Books', icon: BookOpen },
        { id: 'work', label: 'Work', icon: Briefcase },
        { id: 'profile', label: 'Profile', icon: UserIcon },
      ];

  const activeNavLabel = navItems.find((n) => n.id === currentView)?.label || 'Gallery';

  return (
    <div className="relative min-h-screen text-slate-900 dark:text-slate-100 flex">
      {/* Maximalist Silk Aurora Backdrop (GPU compositor-only drift behind glass surfaces) */}
      <div aria-hidden="true" className="vv-aurora-canvas">
        <div className="vv-aurora-orb-1" />
        <div className="vv-aurora-orb-2" />
        <div className="vv-aurora-orb-3" />
      </div>

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 vv-glass-strong border-r border-white/75 sticky top-0 h-screen">
        <div className="h-16 px-5 border-b border-white/70 flex items-center">
          <button type="button" onClick={() => setActiveView('feed')}>
            <BrandLogo size="sm" />
          </button>
        </div>
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto no-scrollbar">
          {navItems.map((item) => {
            const active = currentView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => prefetchView(item.id)}
                onFocus={() => prefetchView(item.id)}
                onClick={() => {
                  if (item.id === 'profile') setViewingProfileCreator(null);
                  setActiveView(item.id);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-xl transition-all duration-150 whitespace-nowrap cursor-pointer ${
                  active
                    ? 'vv-glass-active text-[#0891B2] font-semibold'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <item.icon className="h-4 w-4 shrink-0" />
                <span className="flex-1 text-left">{item.label}</span>
                {item.badge && item.badge > 0 ? (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#D96B0F] text-white tabular-nums shadow-sm">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>
        <div className="p-4 border-t border-slate-200/70 dark:border-white/10 space-y-2.5">
          {isAdmin ? (
            <div className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
              <div className="flex justify-between mb-1">
                <span>Admin Storage</span>
                <span className="font-semibold text-[#0891B2]">
                  {formatBytes(maxFileSizeBytes)} max/file
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {formatBytes(usedBytes)} uploaded
              </p>
            </div>
          ) : (
            <div className="text-xs text-slate-600 dark:text-slate-300">
              <p className="font-medium text-slate-800 truncate">{profile.displayName}</p>
              <p className="text-[11px] text-slate-500">Curated Gallery Member</p>
            </div>
          )}
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-rose-500 rounded-lg hover:bg-slate-100 transition-colors"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] vv-glass-strong border-r border-slate-200/70 dark:border-white/10 flex flex-col h-full">
            <div className="h-16 px-5 border-b border-slate-200/70 dark:border-white/10 flex items-center justify-between">
              <BrandLogo size="sm" />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation"
                className="p-1.5 text-slate-500"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'profile') setViewingProfileCreator(null);
                    setActiveView(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg ${
                    currentView === item.id
                      ? 'bg-[#0891B2]/12 text-[#0891B2] dark:text-[#22D3EE]'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <item.icon className="h-4 w-4 shrink-0" />
                  <span className="flex-1 text-left">{item.label}</span>
                  {item.badge && item.badge > 0 ? (
                    <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded-full bg-[#D96B0F] text-white tabular-nums">
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  ) : null}
                </button>
              ))}
            </nav>
            <div className="p-4 border-t border-slate-200 dark:border-[#232D45]">
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-rose-500"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 lg:px-8 border-b border-slate-200/70 dark:border-white/10 vv-glass-strong flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-[#171E30]"
            >
              <Menu className="h-5 w-5" />
            </button>
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {activeNavLabel}
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label="Open command palette"
              className="hidden sm:inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-xl clay-island text-xs text-slate-600 hover:text-slate-900 transition-all cursor-pointer"
            >
              <Search className="h-3.5 w-3.5 text-slate-400" />
              <span>Search...</span>
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-200">Ctrl K</span>
            </button>
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label="Quick search"
              className="sm:hidden p-2 rounded-xl clay-island text-slate-600 hover:text-slate-900"
            >
              <Search className="h-4 w-4" />
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notifications"
                className="relative p-2 rounded-xl clay-island text-slate-600 hover:text-slate-900"
              >
                <Bell className="h-4 w-4" />
                {unreadNotifs > 0 && (
                  <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[#D96B0F] ring-2 ring-white" />
                )}
              </button>
              {notifOpen && (
                <div className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-16 sm:top-auto sm:mt-2 sm:w-80 rounded-2xl clay-card border border-white/60 p-3.5 z-50 clean-fade-in shadow-2xl">
                  <div className="flex items-center justify-between px-2 pb-2.5 border-b border-slate-100">
                    <span className="text-xs font-bold text-slate-800">Notifications</span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs text-slate-400 hover:text-slate-700"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-500">All caught up.</p>
                    ) : (
                      notifications.slice(0, 12).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={async () => {
                            if (!n.isRead) {
                              await markNotificationRead(n.id);
                              setNotifications((prev) =>
                                prev.map((x) => (x.id === n.id ? { ...x, isRead: true } : x))
                              );
                            }
                          }}
                          className={`w-full text-left p-2.5 rounded-lg hover:bg-slate-50/80 transition-colors ${
                            n.isRead ? 'opacity-70' : ''
                          }`}
                        >
                          <p className="text-xs font-medium text-slate-900">{n.title}</p>
                          <p className="text-xs text-slate-500 mt-0.5 leading-snug">
                            {n.message}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setViewingProfileCreator(null);
                setActiveView('profile');
              }}
              className="hidden sm:inline-flex items-center gap-2 pl-2 pr-3.5 py-1.5 rounded-xl clay-island text-xs font-medium text-slate-700 hover:text-slate-900 transition-all cursor-pointer"
            >
              {profile.photoURL ? (
                <img
                  src={profile.photoURL}
                  alt={profile.displayName}
                  referrerPolicy="no-referrer"
                  className="h-6 w-6 rounded-full object-cover ring-1 ring-slate-200"
                />
              ) : (
                <span className="h-6 w-6 rounded-full bg-[#0891B2]/20 text-[#0891B2] text-xs font-bold flex items-center justify-center">
                  {profile.displayName.charAt(0).toUpperCase()}
                </span>
              )}
              <span className="text-xs font-semibold truncate max-w-[120px]">
                {profile.displayName}
              </span>
            </button>
          </div>
        </header>

        <main
          className={`flex-1 max-w-7xl w-full mx-auto ${
            currentView === 'messages' && mobileChatOpen
              ? 'p-2 sm:p-6 lg:p-8 pb-2 lg:pb-8'
              : 'p-3.5 sm:p-6 lg:p-8 pb-24 lg:pb-8'
          }`}
        >
          {currentView !== 'messages' && (
            <FrequentTasksBar
              currentView={currentView}
              isAdmin={isAdmin}
              onNavigate={(view) => {
                if (view === 'profile') setViewingProfileCreator(null);
                setActiveView(view);
              }}
              onOpenSearch={() => setCommandOpen(true)}
              onPrefetch={prefetchView}
            />
          )}

          {dataLoading && files.length === 0 && currentView === 'overview' && isAdmin ? (
            <div className="space-y-4">
              <div className="h-10 w-64 rounded-lg bg-slate-200/70 dark:bg-[#171E30] animate-pulse" />
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((k) => (
                  <div
                    key={k}
                    className="h-28 rounded-xl bg-slate-200/70 dark:bg-[#171E30] animate-pulse"
                  />
                ))}
              </div>
            </div>
          ) : (
            <Suspense
              fallback={
                <div className="space-y-4">
                  <div className="h-8 w-52 rounded-lg bg-white/60 animate-pulse" />
                  <div className="h-64 rounded-2xl bg-white/50 animate-pulse" />
                </div>
              }
            >
              <div key={currentView} className="clean-fade-in">
              {currentView === 'overview' && isAdmin && (
                <DashboardOverview
                  profile={profile}
                  files={files}
                  folders={folders}
                  sharedLinks={sharedLinks}
                  outgoingShares={outgoingShares}
                  auditLogs={auditLogs}
                  onQuickUpload={() => {
                    setUploadFolderId(currentFolderId);
                    setActiveView('uploads');
                  }}
                  onOpenLibrary={() => setActiveView('files')}
                  onOpenFeed={() => setActiveView('feed')}
                  onOpenCommandPalette={() => setCommandOpen(true)}
                  onPreviewFile={(file) => setPreviewState({ file, list: files.filter((f) => !f.isTrashed), canManage: true })}
                />
              )}

              {currentView === 'feed' && (
                <FeedView
                  profile={profile}
                  isAdmin={isAdmin}
                  userFiles={files}
                  preselectedFileId={feedPreselectFileId}
                  onClearPreselectedFile={() => setFeedPreselectFileId(null)}
                  onOpenLibrary={() => setActiveView('files')}
                  onMessageCreator={(creator) => {
                    setDmRecipient(creator);
                    setActiveView('messages');
                  }}
                  onViewProfile={(creator) => {
                    setViewingProfileCreator(creator.uid === profile.uid ? null : creator);
                    setActiveView('profile');
                  }}
                  onWorkspaceRefresh={refreshWorkspace}
                />
              )}

              {currentView === 'stories' && (
                <StoriesView
                  isAdmin={isAdmin}
                  onGoToUploads={() => setActiveView('uploads')}
                />
              )}

              {currentView === 'ebooks' && (
                <EbooksView
                  isAdmin={isAdmin}
                  onGoToUploads={() => setActiveView('uploads')}
                />
              )}

              {currentView === 'marketplace' && (
                <MarketplaceView
                  isAdmin={isAdmin}
                  onOpenAdminMarketplace={() => setActiveView('admin')}
                />
              )}

              {currentView === 'work' && (
                <WorkWithUsView
                  profile={profile}
                  isAdmin={isAdmin}
                  onOpenAdminWork={() => setActiveView('admin')}
                />
              )}

              {currentView === 'profile' && (
                <ProfileView
                  viewerProfile={profile}
                  isAdmin={isAdmin}
                  targetCreator={viewingProfileCreator}
                  userFiles={files}
                  onBackToOwnProfile={() => setViewingProfileCreator(null)}
                  onOpenGallery={() => setActiveView('feed')}
                  onOpenSettings={() => setActiveView('settings')}
                  onOpenLibrary={() => setActiveView('files')}
                  onMessageCreator={(creator) => {
                    setDmRecipient(creator);
                    setActiveView('messages');
                  }}
                  onWorkspaceRefresh={refreshWorkspace}
                />
              )}

              {currentView === 'messages' && (
                <MessagesView
                  profile={profile}
                  conversations={conversations}
                  initialRecipient={dmRecipient}
                  onClearInitialRecipient={() => setDmRecipient(null)}
                  onMobileChatOpenChange={setMobileChatOpen}
                />
              )}

              {isAdmin &&
                (currentView === 'files' ||
                  currentView === 'recent' ||
                  currentView === 'favourites' ||
                  currentView === 'trash') && (
                <MediaLibraryView
                  mode={
                    currentView === 'files'
                      ? 'all'
                      : currentView
                  }
                  files={files}
                  folders={folders}
                  currentFolderId={currentFolderId}
                  openNewFolderSignal={newFolderSignal}
                  onChangeFolder={setCurrentFolderId}
                  onCreateFolder={async (name, parentId) => {
                    await createFolder(authUser.uid, name, parentId);
                    notify('Folder created', 'success', name);
                    await refreshWorkspace();
                  }}
                  onRenameFolder={async (folder, name) => {
                    await renameFolder(folder.id, name);
                    notify('Folder renamed', 'success', name);
                    await refreshWorkspace();
                  }}
                  onDeleteFolder={async (folder) => {
                    await deleteFolderDoc(folder.id);
                    notify('Folder removed', 'success', folder.name);
                    if (currentFolderId === folder.id) setCurrentFolderId('');
                    await refreshWorkspace();
                  }}
                  onPreview={(file, list) => setPreviewState({ file, list, canManage: true })}
                  onShare={(file) => setShareModalFile(file)}
                  onDownload={(file) => void handleDownloadFile(file)}
                  onToggleFavourite={async (file) => {
                    const nextVal = !file.isFavourite;
                    await updateMediaFile(file.id, { isFavourite: nextVal });
                    setFiles((prev) =>
                      prev.map((f) => (f.id === file.id ? { ...f, isFavourite: nextVal } : f))
                    );
                  }}
                  onRenameFile={async (file, name) => {
                    const prevName = file.name;
                    await updateMediaFile(file.id, { name });
                    await refreshWorkspace();
                    showUndo(`Renamed to "${name}"`, async () => {
                      await updateMediaFile(file.id, { name: prevName });
                      await refreshWorkspace();
                    });
                  }}
                  onMoveFiles={async (ids, targetFolderId) => {
                    const prevMap = new Map(
                      files.filter((f) => ids.includes(f.id)).map((f) => [f.id, f.folderId || ''])
                    );
                    for (const id of ids) {
                      await updateMediaFile(id, { folderId: targetFolderId });
                    }
                    await refreshWorkspace();
                    showUndo(`Moved ${ids.length} item${ids.length === 1 ? '' : 's'}`, async () => {
                      for (const [id, oldFolderId] of prevMap.entries()) {
                        await updateMediaFile(id, { folderId: oldFolderId });
                      }
                      await refreshWorkspace();
                    });
                  }}
                  onTrashFiles={async (targetFiles, trashed) => {
                    for (const f of targetFiles) {
                      await updateMediaFile(f.id, { isTrashed: trashed });
                    }
                    await refreshWorkspace();
                    showUndo(
                      `${trashed ? 'Moved to Trash' : 'Restored'} (${targetFiles.length})`,
                      async () => {
                        for (const f of targetFiles) {
                          await updateMediaFile(f.id, { isTrashed: !trashed });
                        }
                        await refreshWorkspace();
                      }
                    );
                  }}
                  onPermanentDeleteFiles={(targetFiles) => setPermanentDeleteTarget(targetFiles)}
                  onPublishToFeed={(file) => {
                    setFeedPreselectFileId(file.id);
                    setActiveView('feed');
                  }}
                  onQuickUpload={() => {
                    setUploadFolderId(currentFolderId);
                    setActiveView('uploads');
                  }}
                />
              )}

              {isAdmin && currentView === 'uploads' && (
                <UploadManagerPanel
                  tasks={uploadTasks}
                  jobs={uploadJobs}
                  folders={folders}
                  selectedFolderId={uploadFolderId}
                  onSelectFolderId={setUploadFolderId}
                  quotaBytes={profile.storageQuotaBytes}
                  usedBytes={usedBytes}
                  maxFileSizeBytes={maxFileSizeBytes}
                  onEnqueueFiles={enqueueFiles}
                  onPauseTask={handlePauseUpload}
                  onResumeTask={handleResumeUpload}
                  onCancelTask={handleCancelUpload}
                  onRetryTask={handleRetryUpload}
                  onClearFinished={() =>
                    setUploadTasks((prev) =>
                      prev.filter((t) => t.status === 'uploading' || t.status === 'pending' || t.status === 'processing' || t.status === 'paused')
                    )
                  }
                />
              )}

              {isAdmin && currentView === 'shared' && (
                <SharedView
                  sharedLinks={sharedLinks}
                  outgoingShares={outgoingShares}
                  sharedWithMe={sharedWithMe}
                  onRefresh={() => void refreshWorkspace()}
                  onPreviewSharedWithMe={(perm) =>
                    setPreviewState({
                      file: permissionToMediaStub(perm),
                      list: [],
                      canManage: false,
                    })
                  }
                />
              )}

              {currentView === 'settings' && (
                <SettingsView
                  profile={profile}
                  isAdmin={isAdmin}
                  usedBytes={usedBytes}
                  sessions={sessions}
                  currentSessionId={currentSessionId}
                  onRefresh={() => void refreshWorkspace()}
                  onDeleteAccount={handleDeleteAccount}
                />
              )}

              {currentView === 'help' && <HelpSupportView profile={profile} />}

              {currentView === 'admin' && isAdmin && (
                <AdminDashboardView currentAdminEmail={profile.email} />
              )}
              </div>
            </Suspense>
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (hidden when inside an active DM thread so keyboard has room) */}
      {!(currentView === 'messages' && mobileChatOpen) && (
        <nav
          aria-label="Mobile navigation"
          className="lg:hidden fixed bottom-3 inset-x-3 z-40 rounded-2xl clay-island shadow-2xl overflow-hidden border border-white/60 pb-[env(safe-area-inset-bottom)]"
        >
          <div className="grid grid-cols-5 h-16">
            {mobileTabs.map((tab) => {
              const active = currentView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onTouchStart={() => prefetchView(tab.id)}
                  onMouseEnter={() => prefetchView(tab.id)}
                  onClick={() => {
                    if (tab.id === 'profile') setViewingProfileCreator(null);
                    setActiveView(tab.id);
                  }}
                  className={`relative flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-all ${
                    active
                      ? 'text-[#0891B2] font-semibold scale-105'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span className="relative">
                    <tab.icon className="h-5 w-5" />
                    {tab.badge && tab.badge > 0 ? (
                      <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#D96B0F] text-white text-[10px] font-semibold flex items-center justify-center tabular-nums shadow-sm">
                        {tab.badge > 9 ? '9+' : tab.badge}
                      </span>
                    ) : null}
                  </span>
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Undo Banner for reversible operations */}
      {undoBanner && (
        <div className="fixed bottom-20 lg:bottom-5 left-1/2 -translate-x-1/2 z-[90] flex items-center gap-3 px-4 py-2.5 rounded-xl border border-[#232D45] bg-[#111624] text-slate-100 shadow-2xl text-xs max-w-[92vw]">
          <span>{undoBanner.label}</span>
          <button
            type="button"
            onClick={async () => {
              const fn = undoBanner.onUndo;
              setUndoBanner(null);
              await fn();
              notify('Change undone', 'info');
            }}
            className="inline-flex items-center gap-1 font-semibold text-[#22D3EE] hover:underline"
          >
            <Undo2 className="h-3.5 w-3.5" />
            Undo
          </button>
          <button
            type="button"
            onClick={() => setUndoBanner(null)}
            aria-label="Dismiss undo notice"
            className="text-slate-400 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Command Palette (Ctrl + K) */}
      <CommandPalette
        open={commandOpen}
        files={files}
        folders={folders}
        isAdmin={isAdmin}
        onClose={() => setCommandOpen(false)}
        onNavigate={(view) => {
          if (view === 'profile') setViewingProfileCreator(null);
          setActiveView(view);
        }}
        onOpenFolder={(folderId) => {
          setCurrentFolderId(folderId);
          setActiveView('files');
        }}
        onPreviewFile={(file) =>
          setPreviewState({ file, list: files.filter((f) => !f.isTrashed), canManage: true })
        }
        onStartUpload={() => {
          setUploadFolderId(currentFolderId);
          setActiveView('uploads');
        }}
        onPromptCreateFolder={() => {
          setActiveView('files');
          setNewFolderSignal((n) => n + 1);
        }}
      />

      {/* Modals */}
      <MediaViewerModal
        file={previewState?.file || null}
        filesList={previewState?.list || []}
        currentUserId={authUser.uid}
        currentUserEmail={profile.email}
        canManage={previewState?.canManage ?? true}
        onClose={() => setPreviewState(null)}
        onNavigate={(nextFile) =>
          setPreviewState((prev) => (prev ? { ...prev, file: nextFile } : null))
        }
        onShare={(f) => {
          setPreviewState(null);
          setShareModalFile(f);
        }}
      />

      <ShareModal
        file={shareModalFile}
        currentUserId={authUser.uid}
        currentUserEmail={profile.email}
        existingLinks={sharedLinks}
        existingPermissions={outgoingShares}
        onClose={() => setShareModalFile(null)}
        onChanged={() => void refreshWorkspace()}
      />

      <ConfirmDialog
        open={Boolean(permanentDeleteTarget)}
        title="Permanently delete selected files?"
        description="This permanently removes the selected files and disables any shared links. You cannot undo this action."
        confirmLabel="Delete Permanently"
        destructive
        busy={deletingPermanent}
        onCancel={() => setPermanentDeleteTarget(null)}
        onConfirm={() => void handlePermanentDeleteConfirm()}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <WorkspaceApp />
      </ToastProvider>
    </ErrorBoundary>
  );
}
