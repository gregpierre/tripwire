import { Skeleton } from "@/components/ui/skeleton";

/**
 * Skeletons shaped like the content they stand in for.
 *
 * A generic grey rectangle tells the reader "something is loading". A
 * skeleton with the right structure tells them *what* is loading and stops
 * the layout jumping when the real content lands.
 */

export function TokenCardSkeleton() {
  return (
    <div className="bg-card flex flex-col gap-4 rounded-xl border p-5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-3">
          <Skeleton className="size-9 shrink-0 rounded-md" />
          <div className="flex flex-col gap-1.5">
            <Skeleton className="h-3.5 w-36" />
            <Skeleton className="h-3 w-20" />
          </div>
        </div>
        <Skeleton className="h-5 w-16 rounded-full" />
      </div>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-2/3" />
      </div>
      <div className="flex gap-1.5">
        <Skeleton className="h-5 w-12 rounded-full" />
        <Skeleton className="h-5 w-16 rounded-full" />
      </div>
      <Skeleton className="ml-auto h-7 w-20 rounded-md" />
    </div>
  );
}

export function TokenGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
      role="status"
      aria-label="Loading honeytokens"
    >
      {Array.from({ length: count }).map((_, i) => (
        <TokenCardSkeleton key={i} />
      ))}
    </div>
  );
}

export function StatTilesSkeleton() {
  return (
    <div className="grid grid-cols-3 gap-3">
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="bg-card flex flex-col gap-2 rounded-xl border p-4">
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-7 w-10" />
        </div>
      ))}
    </div>
  );
}

/** Bars of varying height, so it reads as a chart rather than a block. */
export function ChartSkeleton() {
  const heights = [30, 55, 40, 80, 35, 65, 45, 90, 50, 70, 38, 60];
  return (
    <div
      className="bg-card flex flex-col gap-4 rounded-xl border p-5"
      role="status"
      aria-label="Loading chart"
    >
      <Skeleton className="h-3.5 w-32" />
      <div className="flex h-[180px] items-end gap-1.5">
        {heights.map((h, i) => (
          <Skeleton key={i} className="flex-1 rounded-t-sm" style={{ height: `${h}%` }} />
        ))}
      </div>
    </div>
  );
}

export function EventTableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="overflow-hidden rounded-xl border" role="status" aria-label="Loading events">
      <div className="bg-muted/40 flex gap-4 border-b px-4 py-2.5">
        {["w-16", "w-14", "w-20", "w-24", "w-20"].map((w, i) => (
          <Skeleton key={i} className={`h-3 ${w}`} />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 border-b px-4 py-3 last:border-b-0">
          <div className="flex w-28 flex-col gap-1.5">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-2.5 w-24" />
          </div>
          <Skeleton className="h-5 w-16 shrink-0 rounded-full" />
          <Skeleton className="h-3 w-24 shrink-0" />
          <div className="flex w-32 flex-col gap-1.5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-2.5 w-16" />
          </div>
          <Skeleton className="h-3 w-24 shrink-0" />
        </div>
      ))}
    </div>
  );
}

export function MapSkeleton() {
  return (
    <div
      className="bg-muted/30 relative flex h-[320px] w-full items-center justify-center overflow-hidden rounded-xl border"
      role="status"
      aria-label="Loading map"
    >
      {/* Faint graticule so the placeholder reads as a map, not a void. */}
      <div
        aria-hidden
        className="absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            "linear-gradient(to right, currentColor 1px, transparent 1px), linear-gradient(to bottom, currentColor 1px, transparent 1px)",
          backgroundSize: "48px 32px",
        }}
      />
      <Skeleton className="size-10 rounded-full" />
    </div>
  );
}

export function TokenDetailSkeleton() {
  return (
    <div className="flex flex-col gap-6" role="status" aria-label="Loading token">
      <Skeleton className="h-3 w-32" />
      <div className="flex flex-col gap-2">
        <Skeleton className="h-7 w-64" />
        <Skeleton className="h-3.5 w-28" />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="bg-card flex flex-col gap-3 rounded-xl border p-5 lg:col-span-2">
          <Skeleton className="h-3.5 w-28" />
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex gap-4">
              <Skeleton className="h-3 w-24 shrink-0" />
              <Skeleton className="h-3 flex-1" />
            </div>
          ))}
        </div>
        <div className="bg-card flex flex-col gap-4 rounded-xl border p-5">
          <Skeleton className="h-3.5 w-20" />
          <Skeleton className="h-8 w-12" />
          <Skeleton className="h-3 w-32" />
        </div>
      </div>
    </div>
  );
}
