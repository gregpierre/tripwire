import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  /** Optional secondary line, e.g. an honest caveat about what silence means. */
  footnote?: string;
  action?: React.ReactNode;
  /** `quiet` for "nothing here, and that's fine"; `alert` for a failure. */
  tone?: "quiet" | "alert";
  className?: string;
}

/**
 * An empty state should explain *why* it's empty and what to do next — "No
 * data" tells the reader nothing they can act on.
 *
 * The concentric rings behind the icon are a deliberate motif: an idle radar
 * sweep, which is exactly what an empty TripWire is.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  footnote,
  action,
  tone = "quiet",
  className,
}: EmptyStateProps) {
  const isAlert = tone === "alert";

  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-4 rounded-xl border border-dashed px-6 py-14 text-center",
        isAlert ? "border-destructive/25 bg-destructive/[0.03]" : "bg-muted/20",
        className,
      )}
    >
      <div className="relative flex size-16 items-center justify-center">
        {/* Radar rings — recessive, decorative only. */}
        <span
          aria-hidden
          className={cn(
            "absolute inset-0 rounded-full border",
            isAlert ? "border-destructive/15" : "border-signal/15",
          )}
        />
        <span
          aria-hidden
          className={cn(
            "absolute inset-[18%] rounded-full border",
            isAlert ? "border-destructive/20" : "border-signal/25",
          )}
        />
        <Icon
          className={cn(
            "relative size-5",
            isAlert ? "text-destructive/70" : "text-signal",
          )}
        />
      </div>

      <div className="flex max-w-sm flex-col gap-1.5">
        <p className="text-sm font-medium">{title}</p>
        {description && (
          <p className="text-muted-foreground text-sm leading-relaxed">{description}</p>
        )}
        {footnote && (
          <p className="text-muted-foreground/80 mt-1 text-xs leading-relaxed">{footnote}</p>
        )}
      </div>

      {action}
    </div>
  );
}
