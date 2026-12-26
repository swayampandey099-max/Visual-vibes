import { useMemo } from 'react';
import {
  BookOpen,
  Briefcase,
  Compass,
  FolderOpen,
  MessageSquare,
  Search,
  ShoppingBag,
  Sparkles,
  UploadCloud,
} from 'lucide-react';
import { getFrequentTaskCounts } from '../lib/clientCache';
import type { AppView } from '../types/models';

interface QuickTaskDef {
  id: AppView | 'search';
  label: string;
  sublabel: string;
  icon: typeof Compass;
  accent: string;
  adminOnly?: boolean;
}

const ALL_TASKS: QuickTaskDef[] = [
  {
    id: 'feed',
    label: 'Watch & Feed',
    sublabel: 'Videos & photos',
    icon: Compass,
    accent: 'from-cyan-500/20 to-sky-400/10 text-[#0891B2]',
  },
  {
    id: 'stories',
    label: 'Stories',
    sublabel: 'Daily drops',
    icon: Sparkles,
    accent: 'from-amber-500/22 to-orange-400/10 text-[#D96B0F]',
  },
  {
    id: 'ebooks',
    label: 'E-Books',
    sublabel: 'Read editions',
    icon: BookOpen,
    accent: 'from-emerald-500/20 to-teal-400/10 text-emerald-700',
  },
  {
    id: 'work',
    label: 'Client Work',
    sublabel: 'Projects & brief',
    icon: Briefcase,
    accent: 'from-violet-500/20 to-indigo-400/10 text-indigo-700',
  },
  {
    id: 'marketplace',
    label: 'Store',
    sublabel: 'Covers & packs',
    icon: ShoppingBag,
    accent: 'from-rose-500/20 to-amber-400/10 text-rose-700',
  },
  {
    id: 'uploads',
    label: 'Upload Media',
    sublabel: 'Multi-file & MP4',
    icon: UploadCloud,
    accent: 'from-amber-500/25 to-yellow-400/10 text-[#C25907]',
    adminOnly: true,
  },
  {
    id: 'files',
    label: 'Library',
    sublabel: 'All saved files',
    icon: FolderOpen,
    accent: 'from-sky-500/20 to-cyan-400/10 text-sky-700',
    adminOnly: true,
  },
  {
    id: 'messages',
    label: 'Messages',
    sublabel: 'Direct chat',
    icon: MessageSquare,
    accent: 'from-cyan-500/18 to-indigo-400/10 text-slate-800',
  },
  {
    id: 'search',
    label: 'Quick Search',
    sublabel: 'Jump anywhere',
    icon: Search,
    accent: 'from-slate-500/15 to-white/40 text-slate-700',
  },
];

interface FrequentTasksBarProps {
  currentView: AppView;
  isAdmin: boolean;
  onNavigate: (view: AppView) => void;
  onOpenSearch: () => void;
  onPrefetch?: (view: AppView) => void;
}

export function FrequentTasksBar({
  currentView,
  isAdmin,
  onNavigate,
  onOpenSearch,
  onPrefetch,
}: FrequentTasksBarProps) {
  const orderedTasks = useMemo(() => {
    const counts = getFrequentTaskCounts();
    return ALL_TASKS.filter((t) => !t.adminOnly || isAdmin)
      .sort((a, b) => {
        if (a.id === 'search') return 1;
        if (b.id === 'search') return -1;
        const ua = counts[a.id];
        const ub = counts[b.id];
        const scoreA = (ua?.count || 0) * 10 + (ua?.lastUsed ? 1 : 0);
        const scoreB = (ub?.count || 0) * 10 + (ub?.lastUsed ? 1 : 0);
        return scoreB - scoreA;
      })
      .slice(0, 6);
  }, [isAdmin, currentView]);

  return (
    <section
      aria-label="Frequent tasks"
      className="mb-6 -mx-1 px-1 overflow-x-auto no-scrollbar"
    >
      <div className="flex items-stretch gap-3 min-w-max sm:min-w-0 sm:grid sm:grid-cols-3 lg:grid-cols-6">
        {orderedTasks.map((task) => {
          const isActive = task.id !== 'search' && currentView === task.id;
          return (
            <button
              key={task.id}
              type="button"
              onMouseEnter={() => {
                if (task.id !== 'search' && onPrefetch) onPrefetch(task.id);
              }}
              onFocus={() => {
                if (task.id !== 'search' && onPrefetch) onPrefetch(task.id);
              }}
              onClick={() => {
                if (task.id === 'search') {
                  onOpenSearch();
                } else {
                  onNavigate(task.id);
                }
              }}
              className={`group relative flex items-center gap-3 px-4 py-3 rounded-2xl text-left transition-all duration-200 cursor-pointer shrink-0 w-[168px] sm:w-auto ${
                isActive
                  ? 'vv-glass-active text-slate-900'
                  : 'vv-glass-tile text-slate-800 hover:-translate-y-0.5'
              }`}
            >
              <span
                className={`h-9 w-9 rounded-xl bg-gradient-to-br ${task.accent} flex items-center justify-center shrink-0 shadow-[inset_0_1px_1px_rgba(255,255,255,0.85)] transition-transform duration-200 group-hover:scale-105`}
              >
                <task.icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-semibold text-slate-900 truncate whitespace-nowrap">
                  {task.label}
                </span>
                <span className="block text-[11px] text-slate-500 truncate whitespace-nowrap">
                  {task.sublabel}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
