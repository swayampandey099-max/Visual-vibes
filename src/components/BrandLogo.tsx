export const OFFICIAL_LOGO_PATH = '/assets/aistudio/IMG-20250505-WA0045.jpg_a4f38bdf.jpeg';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showWordmark?: boolean;
  className?: string;
  wordmarkClassName?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandLogoProps['size']>, string> = {
  sm: 'h-8 w-8 rounded-full',
  md: 'h-9 w-9 rounded-full',
  lg: 'h-12 w-12 rounded-full',
  xl: 'h-16 w-16 rounded-full',
};

export function BrandLogo({
  size = 'md',
  showWordmark = true,
  className = '',
  wordmarkClassName = 'text-slate-900 dark:text-slate-100',
}: BrandLogoProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 shrink-0 ${className}`}>
      <span
        className={`relative overflow-hidden bg-[#0F121E] shrink-0 ${SIZE_CLASSES[size]}`}
      >
        <img
          src={OFFICIAL_LOGO_PATH}
          alt="VISUAL VIBES logo"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover scale-[2.35]"
        />
      </span>
      {showWordmark && (
        <span className={`font-display font-bold tracking-tight whitespace-nowrap shrink-0 text-base ${wordmarkClassName}`}>
          VISUAL VIBES
        </span>
      )}
    </span>
  );
}
