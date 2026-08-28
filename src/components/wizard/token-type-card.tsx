import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

interface TokenTypeCardProps {
  icon: LucideIcon;
  title: string;
  description: string;
  selected: boolean;
  onSelect: () => void;
}

/**
 * A selectable card, not a real radio input — the wizard's step-1 grid reads
 * better as clickable cards than as native radio buttons, but it still needs
 * to behave like one for keyboard and screen-reader users, hence the
 * `role="radio"` / `aria-checked` pairing and Enter/Space handling.
 */
export function TokenTypeCard({
  icon: Icon,
  title,
  description,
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
        "hover:border-primary/50 hover:bg-muted/50",
        "focus-visible:ring-ring/50 focus-visible:ring-3 focus-visible:outline-none",
        selected && "border-primary bg-primary/5 dark:bg-primary/10",
      )}
    >
      <div
        className={cn(
          "flex size-9 items-center justify-center rounded-md",
          selected ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
        )}
      >
        <Icon className="size-4" />
      </div>
      <div className="flex flex-col gap-0.5">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-muted-foreground text-xs">{description}</span>
      </div>
    </div>
  );
}
