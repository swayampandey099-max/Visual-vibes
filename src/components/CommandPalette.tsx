import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Compass,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  Folder,
  FolderOpen,
  FolderPlus,
  HelpCircle,
  LayoutDashboard,
  MessageSquare,
  Search,
  Settings,
  Share2,
  Shield,
  Star,
  Trash2,
  UploadCloud,
  User,
} from 'lucide-react';
import { formatBytes } from '../shared/mediaConfig';
import type { AppView, FolderItem, MediaFileItem } from '../types/models';

interface CommandItem {
  id: string;
  group: 'Navigation' | 'Actions' | 'Folders' | 'Files';
  label: string;
  meta?: string;
  icon: typeof Search;
  onRun: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  files: MediaFileItem[];
  folders: FolderItem[];
  isAdmin: boolean;
  onClose: () => void;
  onNavigate: (view: AppView) => void;
  onOpenFolder: (folderId: string) => void;
  onPreviewFile: (file: MediaFileItem) => void;
  onStartUpload: () => void;
  onPromptCreateFolder: () => void;
}

function getMediaIcon(type: MediaFileItem['mediaType']) {
  if (type === 'image') return FileImage;
  if (type === 'video') return FileVideo;
  if (type === 'audio') return FileAudio;
  return FileText;
}

export function CommandPalette({
  open,
  files,
  folders,
  isAdmin,
  onClose,
  onNavigate,
  onOpenFolder,
  onPreviewFile,
  onStartUpload,
  onPromptCreateFolder,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const q = query.trim().toLowerCase();

    const nav: CommandItem[] = [
      { id: 'nav-feed', group: 'Navigation', label: 'Gallery', meta: 'Curated showcase', icon: Compass, onRun: () => onNavigate('feed') },
      ...(isAdmin
        ? [
            { id: 'nav-overview', group: 'Navigation' as const, label: 'Overview', meta: 'Dashboard', icon: LayoutDashboard, onRun: () => onNavigate('overview') },
            { id: 'nav-files', group: 'Navigation' as const, label: 'My Files', meta: 'Media library', icon: FolderOpen, onRun: () => onNavigate('files') },
            { id: 'nav-recent', group: 'Navigation' as const, label: 'Recent', meta: 'Recently opened', icon: Clock, onRun: () => onNavigate('recent') },
            { id: 'nav-shared', group: 'Navigation' as const, label: 'Shared', meta: 'Links & access', icon: Share2, onRun: () => onNavigate('shared') },
            { id: 'nav-favourites', group: 'Navigation' as const, label: 'Favourites', meta: 'Starred media', icon: Star, onRun: () => onNavigate('favourites') },
            { id: 'nav-uploads', group: 'Navigation' as const, label: 'Uploads', meta: 'Queue & history', icon: UploadCloud, onRun: () => onNavigate('uploads') },
            { id: 'nav-trash', group: 'Navigation' as const, label: 'Trash', meta: 'Deleted items', icon: Trash2, onRun: () => onNavigate('trash') },
            { id: 'nav-admin', group: 'Navigation' as const, label: 'Admin Console', meta: 'Platform controls', icon: Shield, onRun: () => onNavigate('admin') },
          ]
        : []),
      { id: 'nav-profile', group: 'Navigation', label: 'Profile', meta: isAdmin ? 'Your posts & bio' : 'Saved bookmarks & bio', icon: User, onRun: () => onNavigate('profile') },
      { id: 'nav-messages', group: 'Navigation', label: 'Messages', meta: 'Direct messages', icon: MessageSquare, onRun: () => onNavigate('messages') },
      { id: 'nav-settings', group: 'Navigation', label: 'Settings', meta: 'Account & security', icon: Settings, onRun: () => onNavigate('settings') },
      { id: 'nav-help', group: 'Navigation', label: 'Help & Support', meta: 'Guides & FAQ', icon: HelpCircle, onRun: () => onNavigate('help') },
    ];

    const actions: CommandItem[] = isAdmin
      ? [
          { id: 'act-upload', group: 'Actions', label: 'Upload media files', meta: 'Open upload manager', icon: UploadCloud, onRun: onStartUpload },
          { id: 'act-folder', group: 'Actions', label: 'Create new folder', meta: 'Organize library', icon: FolderPlus, onRun: onPromptCreateFolder },
        ]
      : [];

    const folderItems: CommandItem[] = isAdmin
      ? folders
          .filter((f) => !f.isTrashed)
          .filter((f) => !q || f.name.toLowerCase().includes(q))
          .slice(0, q ? 8 : 4)
          .map((f) => ({
            id: `fld-${f.id}`,
            group: 'Folders',
            label: f.name,
            meta: 'Folder',
            icon: Folder,
            onRun: () => onOpenFolder(f.id),
          }))
      : [];

    const fileItems: CommandItem[] = isAdmin
      ? files
          .filter((f) => !f.isTrashed)
          .filter(
            (f) =>
              !q ||
              f.name.toLowerCase().includes(q) ||
              f.extension.toLowerCase().includes(q) ||
              f.mediaType.toLowerCase().includes(q)
          )
          .slice(0, q ? 12 : 6)
          .map((f) => ({
            id: `fil-${f.id}`,
            group: 'Files',
            label: f.name,
            meta: `${f.mediaType.toUpperCase()} · ${formatBytes(f.sizeBytes)}`,
            icon: getMediaIcon(f.mediaType),
            onRun: () => onPreviewFile(f),
          }))
      : [];

    const filteredNav = q ? nav.filter((n) => n.label.toLowerCase().includes(q) || (n.meta || '').toLowerCase().includes(q)) : nav;
    const filteredAct = q ? actions.filter((a) => a.label.toLowerCase().includes(q) || (a.meta || '').toLowerCase().includes(q)) : actions;

    return [...filteredAct, ...fileItems, ...folderItems, ...filteredNav];
  }, [query, files, folders, isAdmin, onNavigate, onOpenFolder, onPreviewFile, onStartUpload, onPromptCreateFolder]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => Math.min(items.length - 1, i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter' && items[activeIndex]) {
        e.preventDefault();
        items[activeIndex].onRun();
        onClose();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, items, activeIndex, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[95] flex items-start justify-center pt-[12vh] px-4 bg-slate-950/45 backdrop-blur-md clean-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={onClose}
    >
      <div
        className="clay-card w-full max-w-xl rounded-3xl border border-white/70 shadow-2xl overflow-hidden clean-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200/70 dark:border-white/10">
          <Search className="h-4 w-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search files, folders, pages, or run an action..."
            className="flex-1 bg-transparent text-sm text-[#0F172A] dark:text-[#EDF0F5] placeholder:text-slate-400 focus:outline-none"
          />
          <kbd className="hidden sm:inline-block text-[11px] font-medium px-2 py-0.5 rounded border border-slate-200/80 dark:border-white/10 text-slate-500 dark:text-slate-400">
            ESC
          </kbd>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2">
          {items.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No matching files, folders, or commands.
            </p>
          ) : (
            items.map((item, idx) => {
              const prevGroup = idx > 0 ? items[idx - 1].group : null;
              const showHeader = item.group !== prevGroup;
              const isSelected = idx === activeIndex;
              return (
                <div key={item.id}>
                  {showHeader && (
                    <p className="px-3 pt-2.5 pb-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                      {item.group}
                    </p>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      item.onRun();
                      onClose();
                    }}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-left transition-colors ${
                      isSelected
                        ? 'bg-[#0891B2]/10 text-[#0891B2] dark:text-[#22D3EE]'
                        : 'text-[#14171F] dark:text-[#EDF0F5] hover:bg-slate-100 dark:hover:bg-[#171E30]'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <item.icon className="h-4 w-4 shrink-0 opacity-80" />
                      <span className="text-sm font-medium truncate">{item.label}</span>
                    </span>
                    {item.meta && (
                      <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
                        {item.meta}
                      </span>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-slate-200/70 dark:border-white/10 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>Use arrow keys to navigate, Enter to select</span>
          <span className="font-medium">Ctrl + K</span>
        </div>
      </div>
    </div>
  );
}
