import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

interface TokenTypeCardProps {
  icon: LucideIcon;
  title: string;
  description: string;
  /** How the trigger reaches us — http, cloudtrail, dns, email. */
  vector?: string;
  selected: boolean;
  onSelect: () => void;
}

/**
 * A selectable card rather than a native radio — cards read better than radio
 * buttons for this grid, but it still has to behave like one radio group for
 * keyboard and screen-reader users, hence role/aria-checked and Enter/Space.
 */
export function TokenTypeCard({
  icon: Icon,
  title,
  description,
  vector,
  selected,
  onSelect,
}: TokenTypeCardProps) {
  return (
    <div
      role="radio"
      aria-checked={selected}
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
      }}
      className={cn(
        "flex cursor-pointer flex-col gap-2 rounded-lg border p-4 text-left transition-colors",
        "hover:border-signal/50 hover:bg-muted/50",
        "focus-visible:ring-ring/50 focus-visible:ring-3 focus-visible:outline-none",
        selected && "border-signal bg-signal-muted",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={cn(
            "flex size-9 items-center justify-center rounded-md",
            selected ? "bg-signal text-signal-foreground" : "bg-muted text-muted-foreground",
          )}
        >
          <Icon className="size-4" />
        </span>
        {vector && <span className="eyebrow">{vector}</span>}
      </div>
      <div className="flex flex-col gap-0.5">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-muted-foreground text-xs leading-snug">{description}</span>
      </div>
    </div>
  );
}
