import { useEffect, useMemo, useState } from 'react';
import {
  ChevronRight,
  Compass,
  Download,
  Eye,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  Folder,
  FolderInput,
  FolderPlus,
  Grid,
  History,
  List,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  Search,
  Share2,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatBytes } from '../shared/mediaConfig';
import type { FolderItem, MediaFileItem } from '../types/models';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';

export type LibraryMode = 'all' | 'recent' | 'favourites' | 'trash';

const RECENT_SEARCHES_KEY = 'vv_recent_searches';
const PAGE_SIZE = 48;

interface MediaLibraryViewProps {
  mode: LibraryMode;
  files: MediaFileItem[];
  folders: FolderItem[];
  currentFolderId: string;
  openNewFolderSignal?: number;
  onChangeFolder: (folderId: string) => void;
  onCreateFolder: (name: string, parentId?: string) => Promise<void>;
  onRenameFolder: (folder: FolderItem, name: string) => Promise<void>;
  onDeleteFolder: (folder: FolderItem) => Promise<void>;
  onPreview: (file: MediaFileItem, list: MediaFileItem[]) => void;
  onShare: (file: MediaFileItem) => void;
  onDownload: (file: MediaFileItem) => void;
  onToggleFavourite: (file: MediaFileItem) => void;
  onRenameFile: (file: MediaFileItem, name: string) => Promise<void>;
  onMoveFiles: (fileIds: string[], targetFolderId: string) => Promise<void>;
  onTrashFiles: (files: MediaFileItem[], trashed: boolean) => Promise<void>;
  onPermanentDeleteFiles: (files: MediaFileItem[]) => void;
  onPublishToFeed?: (file: MediaFileItem) => void;
  onQuickUpload: () => void;
}

function loadRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s) => typeof s === 'string').slice(0, 6) : [];
  } catch {
    return [];
  }
}

export function MediaLibraryView({
  mode,
  files,
  folders,
  currentFolderId,
  openNewFolderSignal = 0,
  onChangeFolder,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onPreview,
  onShare,
  onDownload,
  onToggleFavourite,
  onRenameFile,
  onMoveFiles,
  onTrashFiles,
  onPermanentDeleteFiles,
  onPublishToFeed,
  onQuickUpload,
}: MediaLibraryViewProps) {
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [search, setSearch] = useState('');
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());
  const [searchFocused, setSearchFocused] = useState(false);
  const [typeFilter, setTypeFilter] = useState<'all' | 'image' | 'video' | 'audio' | 'pdf'>('all');
  const [dateFilter, setDateFilter] = useState<'all' | '7d' | '30d'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'name' | 'size'>('newest');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  // Create & rename inline state (no window.prompt!)
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [moveTargetId, setMoveTargetId] = useState('');

  // Drag & drop state
  const [draggingFileId, setDraggingFileId] = useState<string | null>(null);
  const [dropFolderId, setDropFolderId] = useState<string | null>(null);

  // Right-click context menu
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    items: ContextMenuItem[];
  } | null>(null);

  useEffect(() => {
    if (openNewFolderSignal > 0 && mode === 'all') {
      setCreatingFolder(true);
    }
  }, [openNewFolderSignal, mode]);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [mode, currentFolderId, search, typeFilter, dateFilter, sortBy]);

  function commitRecentSearch(term: string) {
    const clean = term.trim();
    if (!clean || clean.length < 2) return;
    setRecentSearches((prev) => {
      const next = [clean, ...prev.filter((s) => s.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
      try {
        localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
      return next;
    });
  }

  function clearRecentSearches() {
    setRecentSearches([]);
    try {
      localStorage.removeItem(RECENT_SEARCHES_KEY);
    } catch {
      // ignore
    }
  }

  const breadcrumbs = useMemo(() => {
    const chain: FolderItem[] = [];
    let cursor = currentFolderId;
    let safety = 0;
    while (cursor && safety < 10) {
      const f = folders.find((item) => item.id === cursor);
      if (!f) break;
      chain.unshift(f);
      cursor = f.parentId || '';
      safety += 1;
    }
    return chain;
  }, [currentFolderId, folders]);

  const visibleFolders = useMemo(() => {
    if (mode !== 'all') return [];
    const q = search.trim().toLowerCase();
    return folders.filter((f) => {
      if (f.isTrashed) return false;
      if (q) return f.name.toLowerCase().includes(q);
      return (f.parentId || '') === currentFolderId;
    });
  }, [mode, folders, currentFolderId, search]);

  const filteredFiles = useMemo(() => {
    const now = Date.now();
    const q = search.trim().toLowerCase();

    return files
      .filter((f) => {
        if (mode === 'trash') return f.isTrashed;
        if (f.isTrashed) return false;
        if (mode === 'favourites' && !f.isFavourite) return false;
        if (mode === 'all' && !q && (f.folderId || '') !== currentFolderId) return false;
        if (typeFilter !== 'all' && f.mediaType !== typeFilter) return false;
        if (q) {
          const inName = f.name.toLowerCase().includes(q);
          const inExt = f.extension.toLowerCase().includes(q);
          const inTags = (f.tags || []).some((t) => t.toLowerCase().includes(q));
          if (!inName && !inExt && !inTags) return false;
        }
        if (dateFilter !== 'all') {
          const ts = f.createdAt?.toMillis() ?? now;
          const days = dateFilter === '7d' ? 7 : 30;
          if (now - ts > days * 86400_000) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'name') return a.name.localeCompare(b.name);
        if (sortBy === 'size') return b.sizeBytes - a.sizeBytes;
        if (sortBy === 'oldest') return (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0);
        if (mode === 'recent') {
          return (b.lastAccessedAt?.toMillis() ?? b.createdAt?.toMillis() ?? 0) -
            (a.lastAccessedAt?.toMillis() ?? a.createdAt?.toMillis() ?? 0);
        }
        return (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0);
      });
  }, [files, mode, currentFolderId, search, typeFilter, dateFilter, sortBy]);

  const renderedFiles = useMemo(
    () => filteredFiles.slice(0, visibleLimit),
    [filteredFiles, visibleLimit]
  );

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function openFileContextMenu(e: React.MouseEvent, file: MediaFileItem) {
    e.preventDefault();
    e.stopPropagation();
    const items: ContextMenuItem[] =
      mode === 'trash'
        ? [
            {
              id: 'restore',
              label: 'Restore from Trash',
              icon: RotateCcw,
              onSelect: () => void onTrashFiles([file], false),
            },
            {
              id: 'perm-del',
              label: 'Delete permanently',
              icon: Trash2,
              danger: true,
              dividerBefore: true,
              onSelect: () => onPermanentDeleteFiles([file]),
            },
          ]
        : [
            {
              id: 'preview',
              label: 'Preview',
              icon: Eye,
              onSelect: () => onPreview(file, filteredFiles),
            },
            {
              id: 'share',
              label: 'Share settings',
              icon: Share2,
              onSelect: () => onShare(file),
            },
            ...(onPublishToFeed && file.status === 'ready'
              ? [
                  {
                    id: 'feed',
                    label: 'Publish to Visual Feed',
                    icon: Compass,
                    onSelect: () => onPublishToFeed(file),
                  },
                ]
              : []),
            {
              id: 'download',
              label: 'Download original',
              icon: Download,
              onSelect: () => onDownload(file),
            },
            {
              id: 'fav',
              label: file.isFavourite ? 'Remove favourite' : 'Add to favourites',
              icon: Star,
              dividerBefore: true,
              onSelect: () => onToggleFavourite(file),
            },
            {
              id: 'rename',
              label: 'Rename',
              icon: Pencil,
              onSelect: () => {
                setRenamingId(file.id);
                setRenameValue(file.name);
              },
            },
            ...(folders.some((f) => !f.isTrashed)
              ? [
                  {
                    id: 'move-root',
                    label: 'Move to Library root',
                    icon: FolderInput,
                    disabled: !file.folderId,
                    onSelect: () => void onMoveFiles([file.id], ''),
                  },
                ]
              : []),
            {
              id: 'trash',
              label: 'Move to Trash',
              icon: Trash2,
              danger: true,
              dividerBefore: true,
              onSelect: () => void onTrashFiles([file], true),
            },
          ];

    setContextMenu({ x: e.clientX, y: e.clientY, items });
  }

  function openFolderContextMenu(e: React.MouseEvent, folder: FolderItem) {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          id: 'open',
          label: 'Open folder',
          icon: Folder,
          onSelect: () => onChangeFolder(folder.id),
        },
        {
          id: 'rename',
          label: 'Rename folder',
          icon: Pencil,
          onSelect: () => {
            setRenamingFolderId(folder.id);
            setRenameValue(folder.name);
          },
        },
        {
          id: 'delete',
          label: 'Delete folder',
          icon: Trash2,
          danger: true,
          dividerBefore: true,
          onSelect: () => void onDeleteFolder(folder),
        },
      ],
    });
  }

  async function handleDropOnFolder(targetFolderId: string, e: React.DragEvent) {
    e.preventDefault();
    setDropFolderId(null);
    const draggedId = e.dataTransfer.getData('text/vv-file-id') || draggingFileId;
    setDraggingFileId(null);
    if (!draggedId) return;
    const idsToMove =
      selectedIds.has(draggedId) && selectedIds.size > 1
        ? Array.from(selectedIds)
        : [draggedId];
    await onMoveFiles(idsToMove, targetFolderId);
    setSelectedIds(new Set());
  }

  const selectedFiles = filteredFiles.filter((f) => selectedIds.has(f.id));

  function MediaIcon({ type, large = false }: { type: MediaFileItem['mediaType']; large?: boolean }) {
    const cls = large ? 'h-7 w-7' : 'h-4 w-4';
    if (type === 'image') return <FileImage className={`${cls} text-[#0891B2] dark:text-[#22D3EE]`} />;
    if (type === 'video') return <FileVideo className={`${cls} text-[#D96B0F] dark:text-[#F59E0B]`} />;
    if (type === 'audio') return <FileAudio className={`${cls} text-emerald-600 dark:text-emerald-400`} />;
    return <FileText className={`${cls} text-slate-500 dark:text-slate-400`} />;
  }

  const pageTitle =
    mode === 'trash'
      ? 'Trash'
      : mode === 'favourites'
      ? 'Favourites'
      : mode === 'recent'
      ? 'Recent Files'
      : 'My Files';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#14171F] dark:text-[#EDF0F5]">
            {pageTitle}
          </h1>
          {mode === 'all' && (
            <div className="flex items-center flex-wrap gap-1 mt-1 text-xs text-slate-500 dark:text-slate-400">
              <button
                type="button"
                onClick={() => onChangeFolder('')}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDropFolderId('__root__');
                }}
                onDragLeave={() => setDropFolderId(null)}
                onDrop={(e) => void handleDropOnFolder('', e)}
                className={`px-1.5 py-0.5 rounded font-medium transition-colors ${
                  dropFolderId === '__root__'
                    ? 'bg-[#0891B2]/15 text-[#0891B2] dark:text-[#22D3EE]'
                    : 'hover:text-[#14171F] dark:hover:text-white'
                }`}
              >
                Library
              </button>
              {breadcrumbs.map((crumb) => (
                <span key={crumb.id} className="inline-flex items-center gap-1">
                  <ChevronRight className="h-3 w-3" />
                  <button
                    type="button"
                    onClick={() => onChangeFolder(crumb.id)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDropFolderId(crumb.id);
                    }}
                    onDragLeave={() => setDropFolderId(null)}
                    onDrop={(e) => void handleDropOnFolder(crumb.id, e)}
                    className={`px-1.5 py-0.5 rounded transition-colors ${
                      dropFolderId === crumb.id
                        ? 'bg-[#0891B2]/15 text-[#0891B2] dark:text-[#22D3EE]'
                        : 'hover:text-[#14171F] dark:hover:text-white'
                    }`}
                  >
                    {crumb.name}
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          {mode === 'all' && (
            <button
              type="button"
              onClick={() => setCreatingFolder((v) => !v)}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium border border-[#E4E7EC] dark:border-[#232D45] bg-white dark:bg-[#111624] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#171E30] rounded-lg transition-colors whitespace-nowrap"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              <span>New Folder</span>
            </button>
          )}
          {mode !== 'trash' && (
            <button
              type="button"
              onClick={onQuickUpload}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg transition-colors whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Upload</span>
            </button>
          )}
        </div>
      </div>

      {/* Inline Create Folder Bar */}
      {creatingFolder && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newFolderName.trim()) return;
            await onCreateFolder(newFolderName.trim(), currentFolderId || undefined);
            setNewFolderName('');
            setCreatingFolder(false);
          }}
          className="flex items-center gap-3 rounded-xl border border-[#E4E7EC] dark:border-[#232D45] bg-white dark:bg-[#111624] p-3"
        >
          <Folder className="h-4 w-4 text-[#0891B2] dark:text-[#22D3EE] shrink-0" />
          <input
            type="text"
            autoFocus
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder="Folder name"
            className="flex-1 bg-transparent text-sm focus:outline-none text-[#14171F] dark:text-[#EDF0F5]"
          />
          <button
            type="button"
            onClick={() => setCreatingFolder(false)}
            className="px-3 py-1.5 text-xs text-slate-500 hover:text-[#14171F] dark:hover:text-slate-200"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="px-4 py-1.5 text-xs font-semibold text-white bg-[#0891B2] hover:bg-[#0E7490] rounded-md"
          >
            Create
          </button>
        </form>
      )}

      {/* Search / Filter / Sort Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRecentSearch(search);
              }}
              placeholder="Search name, extension, or tag..."
              className="w-full rounded-lg border border-[#E4E7EC] dark:border-[#232D45] bg-white dark:bg-[#111624] pl-9 pr-8 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}

            {/* Recent Searches Dropdown */}
            {searchFocused && !search && recentSearches.length > 0 && (
              <div className="absolute left-0 right-0 mt-1.5 z-30 rounded-xl border border-[#E4E7EC] dark:border-[#232D45] bg-white dark:bg-[#111624] shadow-lg p-2">
                <div className="flex items-center justify-between px-2 py-1 text-[11px] text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <History className="h-3 w-3" />
                    Recent searches
                  </span>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      clearRecentSearches();
                    }}
                    className="hover:text-slate-700 dark:hover:text-white"
                  >
                    Clear
                  </button>
                </div>
                {recentSearches.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setSearch(term);
                      setSearchFocused(false);
                    }}
                    className="w-full text-left px-2 py-1.5 rounded-md text-xs text-[#14171F] dark:text-[#EDF0F5] hover:bg-slate-100 dark:hover:bg-[#171E30]"
                  >
                    {term}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/60 dark:bg-[#171E30]">
            {(['all', 'image', 'video', 'audio', 'pdf'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  typeFilter === t
                    ? 'bg-white dark:bg-[#0B0E17] text-[#14171F] dark:text-[#EDF0F5] shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-[#14171F] dark:hover:text-white'
                }`}
              >
                {t === 'all' ? 'All' : t === 'pdf' ? 'PDF' : t.charAt(0).toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <select
            value={dateFilter}
            aria-label="Filter by date"
            onChange={(e) => setDateFilter(e.target.value as 'all' | '7d' | '30d')}
            className="rounded-lg border border-[#E4E7EC] dark:border-[#232D45] bg-white dark:bg-[#111624] px-2.5 py-2 text-xs"
          >
            <option value="all">Any time</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
          </select>
          <select
            value={sortBy}
            aria-label="Sort files"
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="rounded-lg border border-[#E4E7EC] dark:border-[#232D45] bg-white dark:bg-[#111624] px-2.5 py-2 text-xs"
          >
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
            <option value="name">Name</option>
            <option value="size">Size</option>
          </select>
          <div className="flex items-center border border-[#E4E7EC] dark:border-[#232D45] rounded-lg overflow-hidden bg-white dark:bg-[#111624]">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              className={`p-2 ${viewMode === 'grid' ? 'bg-slate-100 dark:bg-[#171E30] text-[#14171F] dark:text-white' : 'text-slate-500'}`}
            >
              <Grid className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="List view"
              className={`p-2 ${viewMode === 'list' ? 'bg-slate-100 dark:bg-[#171E30] text-[#14171F] dark:text-white' : 'text-slate-500'}`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Multi-select action bar */}
      {selectedFiles.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#0891B2]/40 bg-[#0891B2]/5 px-4 py-2.5">
          <span className="text-xs font-medium text-[#14171F] dark:text-[#EDF0F5] tabular-nums">
            {selectedFiles.length} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {mode !== 'trash' && (
              <>
                <select
                  value={moveTargetId}
                  onChange={(e) => setMoveTargetId(e.target.value)}
                  className="rounded-md border border-[#E4E7EC] dark:border-[#232D45] bg-white dark:bg-[#111624] px-2.5 py-1 text-xs"
                >
                  <option value="">Library root</option>
                  {folders
                    .filter((f) => !f.isTrashed)
                    .map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  onClick={async () => {
                    await onMoveFiles(selectedFiles.map((f) => f.id), moveTargetId);
                    setSelectedIds(new Set());
                  }}
                  className="px-3 py-1 text-xs font-medium rounded-md border border-[#E4E7EC] dark:border-[#232D45] hover:bg-white dark:hover:bg-[#171E30]"
                >
                  Move
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await onTrashFiles(selectedFiles, true);
                    setSelectedIds(new Set());
                  }}
                  className="px-3 py-1 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-md"
                >
                  Move to Trash
                </button>
              </>
            )}
            {mode === 'trash' && (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    await onTrashFiles(selectedFiles, false);
                    setSelectedIds(new Set());
                  }}
                  className="px-3 py-1 text-xs font-medium text-[#0891B2] dark:text-[#22D3EE]"
                >
                  Restore
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onPermanentDeleteFiles(selectedFiles);
                    setSelectedIds(new Set());
                  }}
                  className="px-3 py-1 text-xs font-medium text-rose-600 dark:text-rose-400"
                >
                  Delete Permanently
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="px-2 py-1 text-xs text-slate-500 hover:text-[#14171F] dark:hover:text-white"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Folders Grid (Drop Targets + Right-Click Context Menu) */}
      {visibleFolders.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {visibleFolders.map((folder) => {
            const isRenamingThis = renamingFolderId === folder.id;
            const isDropTarget = dropFolderId === folder.id;
            return (
              <div
                key={folder.id}
                onContextMenu={(e) => openFolderContextMenu(e, folder)}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDropFolderId(folder.id);
                }}
                onDragLeave={() => setDropFolderId(null)}
                onDrop={(e) => void handleDropOnFolder(folder.id, e)}
                className={`group flex items-center justify-between gap-2 rounded-xl border px-4 py-3 transition-colors ${
                  isDropTarget
                    ? 'border-[#0891B2] bg-[#0891B2]/10'
                    : 'border-[#E4E7EC] dark:border-[#232D45] bg-white dark:bg-[#111624] hover:border-[#0891B2]/50'
                }`}
              >
                {isRenamingThis ? (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (renameValue.trim()) {
                        await onRenameFolder(folder, renameValue.trim());
                      }
                      setRenamingFolderId(null);
                    }}
                    className="flex-1 flex items-center gap-2 min-w-0"
                  >
                    <Folder className="h-4 w-4 text-[#0891B2] shrink-0" />
                    <input
                      autoFocus
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onBlur={() => setRenamingFolderId(null)}
                      className="w-full rounded border border-[#0891B2] bg-transparent px-1.5 py-0.5 text-xs focus:outline-none"
                    />
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => onChangeFolder(folder.id)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    <Folder className="h-5 w-5 text-[#0891B2] dark:text-[#22D3EE] shrink-0" />
                    <span className="text-sm font-medium text-[#14171F] dark:text-[#EDF0F5] truncate">
                      {folder.name}
                    </span>
                  </button>
                )}
                {!isRenamingThis && (
                  <button
                    type="button"
                    onClick={(e) => openFolderContextMenu(e, folder)}
                    aria-label={`Folder options for ${folder.name}`}
                    className="p-1 text-slate-400 hover:text-[#14171F] dark:hover:text-white opacity-70 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shrink-0"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Files Display */}
      {filteredFiles.length === 0 ? (
        <div className="rounded-xl border border-[#E4E7EC] dark:border-[#232D45] bg-white dark:bg-[#111624] py-16 px-6 text-center">
          <p className="text-sm font-medium text-[#14171F] dark:text-[#EDF0F5]">
            {mode === 'trash'
              ? 'Trash is empty'
              : search
              ? 'No matching files found'
              : mode === 'favourites'
              ? 'No favourite files yet'
              : 'No files in this folder'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-5">
            {mode === 'trash'
              ? 'Deleted items remain here until permanently removed.'
              : 'Drag files onto folders to organize, or right-click any item for quick actions.'}
          </p>
          {mode !== 'trash' && !search && (
            <button
              type="button"
              onClick={onQuickUpload}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg"
            >
              Upload Media
            </button>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {renderedFiles.map((file) => {
            const isSelected = selectedIds.has(file.id);
            const isRenaming = renamingId === file.id;
            return (
              <article
                key={file.id}
                draggable={mode !== 'trash'}
                onDragStart={(e) => {
                  setDraggingFileId(file.id);
                  e.dataTransfer.setData('text/vv-file-id', file.id);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragEnd={() => {
                  setDraggingFileId(null);
                  setDropFolderId(null);
                }}
                onContextMenu={(e) => openFileContextMenu(e, file)}
                className={`rounded-xl border bg-white dark:bg-[#111624] overflow-hidden transition-colors ${
                  isSelected
                    ? 'border-[#0891B2] ring-1 ring-[#0891B2]/30'
                    : draggingFileId === file.id
                    ? 'opacity-60 border-dashed border-[#0891B2]'
                    : 'border-[#E4E7EC] dark:border-[#232D45] hover:border-slate-300 dark:hover:border-slate-600'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onPreview(file, filteredFiles)}
                  className="relative w-full aspect-[16/10] bg-[#F1F3F6] dark:bg-[#0B0E17] flex flex-col items-center justify-center gap-2 border-b border-[#E4E7EC] dark:border-[#1B2336]"
                >
                  <MediaIcon type={file.mediaType} large />
                  <span className="font-mono text-[11px] uppercase text-slate-500 dark:text-slate-400">
                    {file.extension.replace('.', '')}
                  </span>
                </button>
                <div className="p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelect(file.id)}
                        aria-label={`Select ${file.name}`}
                        className="mt-1 rounded border-slate-300 text-[#0891B2] focus:ring-[#0891B2]"
                      />
                      {isRenaming ? (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (renameValue.trim()) {
                              await onRenameFile(file, renameValue.trim());
                            }
                            setRenamingId(null);
                          }}
                          className="flex-1"
                        >
                          <input
                            autoFocus
                            value={renameValue}
                            onChange={(e) => setRenameValue(e.target.value)}
                            onBlur={() => setRenamingId(null)}
                            className="w-full rounded border border-[#0891B2] bg-transparent px-1.5 py-0.5 text-xs focus:outline-none"
                          />
                        </form>
                      ) : (
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#14171F] dark:text-[#EDF0F5] truncate">
                            {file.name}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                            {formatBytes(file.sizeBytes)} ·{' '}
                            {file.isPublicShared ? 'Shared' : 'Private'}
                          </p>
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onToggleFavourite(file)}
                      aria-label={file.isFavourite ? 'Remove from favourites' : 'Add to favourites'}
                      className="text-slate-400 hover:text-amber-500 shrink-0"
                    >
                      <Star
                        className={`h-4 w-4 ${file.isFavourite ? 'fill-amber-400 text-amber-400' : ''}`}
                      />
                    </button>
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-[#1B2336] flex items-center justify-between">
                    {mode === 'trash' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void onTrashFiles([file], false)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#0891B2] dark:text-[#22D3EE]"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Restore
                        </button>
                        <button
                          type="button"
                          onClick={() => onPermanentDeleteFiles([file])}
                          className="inline-flex items-center gap-1 text-xs font-medium text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </button>
                      </>
                    ) : (
                      <>
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => onShare(file)}
                            aria-label={`Share ${file.name}`}
                            className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-[#171E30] hover:text-[#14171F] dark:hover:text-white"
                          >
                            <Share2 className="h-3.5 w-3.5" />
                          </button>
                          {onPublishToFeed && file.status === 'ready' && (
                            <button
                              type="button"
                              onClick={() => onPublishToFeed(file)}
                              title="Publish to Visual Feed"
                              aria-label={`Publish ${file.name} to feed`}
                              className="p-1.5 rounded-md text-slate-500 hover:bg-[#0891B2]/10 hover:text-[#0891B2] dark:hover:text-[#22D3EE]"
                            >
                              <Compass className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onDownload(file)}
                            aria-label={`Download ${file.name}`}
                            className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-[#171E30] hover:text-[#14171F] dark:hover:text-white"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => openFileContextMenu(e, file)}
                          aria-label={`More actions for ${file.name}`}
                          className="p-1.5 rounded-md text-slate-400 hover:bg-slate-100 dark:hover:bg-[#171E30] hover:text-[#14171F] dark:hover:text-white"
                        >
                          <MoreHorizontal className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-[#E4E7EC] dark:border-[#232D45] bg-white dark:bg-[#111624] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E4E7EC] dark:border-[#232D45] text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 w-8"></th>
                <th className="py-3 px-4 font-medium">Name</th>
                <th className="py-3 px-4 font-medium">Type</th>
                <th className="py-3 px-4 font-medium text-right">Size</th>
                <th className="py-3 px-4 font-medium">Access</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#1B2336]">
              {renderedFiles.map((file) => (
                <tr
                  key={file.id}
                  draggable={mode !== 'trash'}
                  onDragStart={(e) => {
                    setDraggingFileId(file.id);
                    e.dataTransfer.setData('text/vv-file-id', file.id);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragEnd={() => {
                    setDraggingFileId(null);
                    setDropFolderId(null);
                  }}
                  onContextMenu={(e) => openFileContextMenu(e, file)}
                  className="hover:bg-slate-50 dark:hover:bg-[#171E30]/60"
                >
                  <td className="py-3 px-4">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(file.id)}
                      onChange={() => toggleSelect(file.id)}
                      aria-label={`Select ${file.name}`}
                      className="rounded border-slate-300"
                    />
                  </td>
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => onPreview(file, filteredFiles)}
                      className="inline-flex items-center gap-2.5 font-medium text-[#14171F] dark:text-[#EDF0F5] hover:text-[#0891B2] dark:hover:text-[#22D3EE]"
                    >
                      <MediaIcon type={file.mediaType} />
                      <span className="truncate max-w-[260px]">{file.name}</span>
                    </button>
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-500 dark:text-slate-400">
                    {file.extension.replace('.', '').toUpperCase()}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {formatBytes(file.sizeBytes)}
                  </td>
                  <td className="py-3 px-4 text-slate-500 dark:text-slate-400">
                    {file.isPublicShared ? 'Shared link' : 'Private'}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={(e) => openFileContextMenu(e, file)}
                      aria-label={`Actions for ${file.name}`}
                      className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-[#171E30] hover:text-[#14171F] dark:hover:text-white"
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Progressive Pagination for large libraries */}
      {filteredFiles.length > visibleLimit && (
        <div className="flex items-center justify-center pt-2">
          <button
            type="button"
            onClick={() => setVisibleLimit((v) => v + PAGE_SIZE)}
            className="px-5 py-2 text-xs font-medium rounded-lg border border-[#E4E7EC] dark:border-[#232D45] bg-white dark:bg-[#111624] text-[#14171F] dark:text-[#EDF0F5] hover:bg-slate-50 dark:hover:bg-[#171E30] tabular-nums"
          >
            Load more ({filteredFiles.length - visibleLimit} remaining)
          </button>
        </div>
      )}

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
}
