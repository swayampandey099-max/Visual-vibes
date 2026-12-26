import type { ReactNode } from 'react';
import { motion } from 'framer-motion';

export interface SlidingTabOption<T extends string> {
  id: T;
  label: ReactNode;
  ariaLabel?: string;
}

interface SlidingTabsProps<T extends string> {
  options: SlidingTabOption<T>[];
  value: T;
  onChange: (value: T) => void;
  layoutId: string;
  variant?: 'amber' | 'surface';
  fullWidth?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

const SPRING_TRANSITION = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 36,
  mass: 0.7,
};

export function SlidingTabs<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  variant = 'amber',
  fullWidth = false,
  size = 'md',
  className = '',
}: SlidingTabsProps<T>) {
  const padClass = size === 'sm' ? 'px-2.5 py-1.5' : 'px-3.5 py-1.5';
  const activeBg = variant === 'amber' ? 'clay-btn-amber' : 'clay-btn-surface';
  const activeText = variant === 'amber' ? 'text-white' : 'text-slate-900';

  return (
    <div
      role="tablist"
      className={`relative inline-flex items-center gap-1 p-1.5 rounded-2xl clay-island border border-white/60 ${
        fullWidth ? 'w-full' : 'w-fit max-w-full'
      } ${className}`}
    >
      {options.map((opt) => {
        const isActive = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-label={opt.ariaLabel}
            onClick={() => onChange(opt.id)}
            className={`relative ${fullWidth ? 'flex-1' : ''} inline-flex items-center justify-center gap-1.5 ${padClass} text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891B2] ${
              isActive ? activeText : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {isActive && (
              <motion.span
                layoutId={layoutId}
                transition={SPRING_TRANSITION}
                aria-hidden="true"
                className={`absolute inset-0 rounded-xl ${activeBg}`}
              />
            )}
            <span className="relative z-10 inline-flex items-center justify-center gap-1.5">
              {opt.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
