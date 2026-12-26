import { useMemo } from 'react';
import { getFrequentTaskCounts } from '../lib/clientCache';
import type { AppView } from '../types/models';

interface QuickTaskDef {
  id: AppView | 'search';
  label: string;
  sublabel: string;
  barColor: string;
  adminOnly?: boolean;
}

const ALL_TASKS: QuickTaskDef[] = [
  {
    id: 'feed',
    label: 'Watch & Feed',
    sublabel: 'Videos & photos',
    barColor: 'bg-[#0891B2]',
  },
  {
    id: 'stories',
    label: 'Stories',
    sublabel: 'Daily drops',
    barColor: 'bg-[#D96B0F]',
  },
  {
    id: 'ebooks',
    label: 'E-Books',
    sublabel: 'TXT & PDF editions',
    barColor: 'bg-emerald-600',
  },
  {
    id: 'work',
    label: 'Client Work',
    sublabel: 'Projects & brief',
    barColor: 'bg-indigo-600',
  },
  {
    id: 'marketplace',
    label: 'Store',
    sublabel: 'Covers & packs',
    barColor: 'bg-amber-600',
  },
  {
    id: 'uploads',
    label: 'Upload Media',
    sublabel: 'Multi-file & MP4',
    barColor: 'bg-[#C25907]',
    adminOnly: true,
  },
  {
    id: 'files',
    label: 'Library',
    sublabel: 'All saved files',
    barColor: 'bg-sky-600',
    adminOnly: true,
  },
  {
    id: 'messages',
    label: 'Messages',
    sublabel: 'Direct chat',
    barColor: 'bg-slate-700',
  },
  {
    id: 'search',
    label: 'Quick Search',
    sublabel: 'Jump anywhere',
    barColor: 'bg-slate-500',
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
              className={`group relative flex flex-col justify-center px-4 py-3 rounded-2xl text-left transition-all duration-200 cursor-pointer shrink-0 w-[156px] sm:w-auto overflow-hidden ${
                isActive
                  ? 'vv-glass-active text-slate-900'
                  : 'vv-glass-tile text-slate-800 hover:-translate-y-0.5'
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute left-0 top-3 bottom-3 w-[3px] rounded-r-full transition-opacity duration-200 ${task.barColor} ${
                  isActive ? 'opacity-100' : 'opacity-45 group-hover:opacity-90'
                }`}
              />
              <span className="block text-[13px] font-semibold tracking-tight text-slate-900 truncate whitespace-nowrap pl-1.5">
                {task.label}
              </span>
              <span className="block text-[11px] text-slate-500 truncate whitespace-nowrap pl-1.5 mt-0.5">
                {task.sublabel}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
