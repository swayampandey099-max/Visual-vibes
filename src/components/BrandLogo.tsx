export const OFFICIAL_LOGO_PATH = '/assets/aistudio/IMG-20250505-WA0045.jpg_a4f38bdf.jpeg';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showWordmark?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandLogoProps['size']>, string> = {
  sm: 'h-8 w-8 rounded-lg',
  md: 'h-9 w-9 rounded-lg',
  lg: 'h-12 w-12 rounded-xl',
  xl: 'h-16 w-16 rounded-2xl',
};

export function BrandLogo({ size = 'md', showWordmark = true, className = '' }: BrandLogoProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 shrink-0 ${className}`}>
      <span
        className={`relative overflow-hidden bg-[#0F121E] border border-[#232D45]/80 shrink-0 ${SIZE_CLASSES[size]}`}
      >
        <img
          src={OFFICIAL_LOGO_PATH}
          alt="VISUAL VIBES logo"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover scale-[2.35]"
        />
      </span>
      {showWordmark && (
        <span className="font-display font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 text-base">
          VISUAL VIBES
        </span>
      )}
    </span>
  );
}
