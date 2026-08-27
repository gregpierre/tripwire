import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { TokenStatus } from "@/lib/api/types";

// The badge component only ships default/secondary/destructive/outline/ghost/link
// variants — none of which read as "healthy" — so `armed` gets a bespoke green
// treatment on top of `outline` rather than a built-in variant.
const STATUS_CONFIG: Record<
  TokenStatus,
  { label: string; variant: "secondary" | "destructive" | "outline"; className?: string }
> = {
  armed: {
    label: "Armed",
    variant: "outline",
    className:
      "border-emerald-600/30 text-emerald-700 dark:border-emerald-400/30 dark:text-emerald-400",
  },
  triggered: {
    label: "Triggered",
    variant: "destructive",
  },
  disabled: {
    label: "Disabled",
    variant: "secondary",
  },
};

export function StatusBadge({ status }: { status: TokenStatus }) {
  const config = STATUS_CONFIG[status];
  return (
    <Badge variant={config.variant} className={cn(config.className)}>
      {config.label}
    </Badge>
  );
}
