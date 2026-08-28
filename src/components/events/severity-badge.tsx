import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { SEVERITY_META } from "@/lib/event-display";
import type { EventSeverity } from "@/lib/api/types";

export function SeverityBadge({ severity }: { severity: EventSeverity }) {
  const meta = SEVERITY_META[severity];
  return (
    <Badge variant="outline" className={cn(meta.badgeClass)}>
      {meta.label}
    </Badge>
  );
}
