import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { SEVERITY_META, severityBand } from "@/lib/event-display";

/**
 * Severity as a band plus the raw 0-100 score.
 *
 * The number is shown alongside the band because the backend's `reasons` are
 * an argument for that number — hiding it would leave the argument with
 * nothing to argue about.
 */
export function SeverityBadge({
  severity,
  showScore = true,
}: {
  severity: number;
  showScore?: boolean;
}) {
  const band = severityBand(severity);
  const meta = SEVERITY_META[band];

  return (
    <Badge variant="outline" className={cn("gap-1", meta.badgeClass)}>
      {meta.label}
      {showScore && <span className="data-value opacity-70">{severity}</span>}
    </Badge>
  );
}
