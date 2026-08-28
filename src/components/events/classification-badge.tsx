import { cn } from "@/lib/utils";
import { CLASSIFICATION_META } from "@/lib/event-display";
import type { Classification } from "@/lib/api/types";

/**
 * What the backend decided a trigger actually was.
 *
 * Benign classifications are rendered quietly rather than hidden. Being able
 * to see "we suppressed 40 Slack unfurls" is what makes the suppression
 * trustworthy — hiding them would just look like missing events.
 */
export function ClassificationBadge({ classification }: { classification: Classification }) {
  const meta = CLASSIFICATION_META[classification];

  return (
    <span
      title={meta.description}
      className={cn(
        "inline-flex h-5 w-fit shrink-0 items-center rounded-full border px-2 font-mono text-[11px] whitespace-nowrap",
        meta.benign
          ? "border-border/60 text-muted-foreground/80"
          : "border-signal/25 bg-signal-muted text-signal",
      )}
    >
      {meta.label}
    </span>
  );
}
