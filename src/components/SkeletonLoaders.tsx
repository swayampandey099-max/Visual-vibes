/**
 * Reusable 3D-bordered shimmer skeleton loaders matching Visual Vibes glass pallets.
 * Zero fake content — rendered strictly while real requests or route chunks load.
 */

interface MediaGridSkeletonProps {
  count?: number;
  columnsClass?: string;
  aspectClass?: string;
  showFooterLines?: boolean;
  showAvatarRow?: boolean;
}

export function MediaGridSkeleton({
  count = 4,
  columnsClass = 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4',
  aspectClass = 'aspect-[3/4]',
  showFooterLines = true,
  showAvatarRow = false,
}: MediaGridSkeletonProps) {
  return (
    <div
      className={`grid ${columnsClass} gap-5`}
      role="status"
      aria-label="Loading content"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="vv-skeleton-pallet rounded-3xl overflow-hidden flex flex-col"
        >
          {showAvatarRow && (
            <div className="p-3.5 flex items-center gap-3">
              <div className="h-9 w-9 rounded-full vv-skeleton shrink-0" />
              <div className="flex-1 space-y-1.5">
                <div className="h-3 w-28 rounded-full vv-skeleton" />
                <div className="h-2.5 w-16 rounded-full vv-skeleton" />
              </div>
            </div>
          )}
          <div className={`${aspectClass} w-full vv-skeleton rounded-none border-x-0 border-t-0`} />
          {showFooterLines && (
            <div className="p-4 space-y-2.5">
              <div className="h-4 w-3/4 rounded-full vv-skeleton" />
              <div className="h-3 w-1/2 rounded-full vv-skeleton" />
              <div className="pt-2 flex items-center justify-between gap-3">
                <div className="h-5 w-16 rounded-full vv-skeleton" />
                <div className="h-8 w-24 rounded-full vv-skeleton" />
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function StoryStripSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div
      className="flex items-center gap-4 overflow-x-auto pb-2 no-scrollbar"
      role="status"
      aria-label="Loading stories"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="flex flex-col items-center gap-2 shrink-0 w-24">
          <div className="h-[74px] w-[74px] rounded-full p-[3px] vv-skeleton-pallet">
            <div className="h-full w-full rounded-full vv-skeleton" />
          </div>
          <div className="h-3 w-14 rounded-full vv-skeleton" />
        </div>
      ))}
    </div>
  );
}

export function FeedPostSkeleton({ count = 2 }: { count?: number }) {
  return (
    <div
      className="max-w-xl mx-auto space-y-6"
      role="status"
      aria-label="Loading feed"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="vv-skeleton-pallet rounded-3xl overflow-hidden"
        >
          <div className="px-4 py-3.5 flex items-center gap-3">
            <div className="h-10 w-10 rounded-full vv-skeleton shrink-0" />
            <div className="flex-1 space-y-2">
              <div className="h-3.5 w-36 rounded-full vv-skeleton" />
              <div className="h-2.5 w-20 rounded-full vv-skeleton" />
            </div>
            <div className="h-7 w-7 rounded-full vv-skeleton" />
          </div>
          <div className="w-full aspect-[4/3] vv-skeleton rounded-none border-x-0" />
          <div className="p-4 space-y-3">
            <div className="flex items-center gap-3">
              <div className="h-7 w-14 rounded-full vv-skeleton" />
              <div className="h-7 w-14 rounded-full vv-skeleton" />
              <div className="h-7 w-7 rounded-full vv-skeleton ml-auto" />
            </div>
            <div className="h-3.5 w-5/6 rounded-full vv-skeleton" />
            <div className="h-3 w-2/3 rounded-full vv-skeleton" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ListRowsSkeleton({
  count = 3,
  compact = false,
}: {
  count?: number;
  compact?: boolean;
}) {
  return (
    <div
      className="space-y-3"
      role="status"
      aria-label="Loading items"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className={`vv-skeleton-pallet rounded-2xl ${
            compact ? 'p-3' : 'p-4 sm:p-5'
          } flex items-center justify-between gap-4`}
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div
              className={`${
                compact ? 'h-9 w-9 rounded-full' : 'h-11 w-11 rounded-xl'
              } vv-skeleton shrink-0`}
            />
            <div className="flex-1 space-y-2 min-w-0">
              <div className="h-3.5 w-2/5 max-w-[180px] rounded-full vv-skeleton" />
              <div className="h-2.5 w-3/5 max-w-[260px] rounded-full vv-skeleton" />
            </div>
          </div>
          <div className="h-7 w-20 rounded-full vv-skeleton shrink-0" />
        </div>
      ))}
    </div>
  );
}

export function ViewSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading view">
      <div className="vv-skeleton-pallet rounded-3xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2.5 flex-1">
          <div className="h-7 w-48 rounded-full vv-skeleton" />
          <div className="h-3.5 w-72 max-w-full rounded-full vv-skeleton" />
        </div>
        <div className="h-10 w-32 rounded-full vv-skeleton shrink-0" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div key={idx} className="vv-skeleton-pallet rounded-2xl p-4 space-y-3">
            <div className="h-8 w-8 rounded-xl vv-skeleton" />
            <div className="h-5 w-20 rounded-full vv-skeleton" />
            <div className="h-3 w-28 rounded-full vv-skeleton" />
          </div>
        ))}
      </div>
      <MediaGridSkeleton count={3} columnsClass="grid-cols-1 md:grid-cols-3" aspectClass="aspect-[4/3]" />
    </div>
  );
}

export function MessagesThreadSkeleton() {
  return (
    <div className="space-y-3.5" role="status" aria-label="Loading messages">
      <div className="flex items-end gap-2">
        <div className="h-11 w-3/5 max-w-[280px] rounded-2xl rounded-bl-md vv-skeleton" />
      </div>
      <div className="flex items-end justify-end">
        <div className="h-11 w-1/2 max-w-[240px] rounded-2xl rounded-br-md vv-skeleton" />
      </div>
      <div className="flex items-end gap-2">
        <div className="h-14 w-2/3 max-w-[320px] rounded-2xl rounded-bl-md vv-skeleton" />
      </div>
      <div className="flex items-end justify-end">
        <div className="h-10 w-2/5 max-w-[200px] rounded-2xl rounded-br-md vv-skeleton" />
      </div>
    </div>
  );
}
