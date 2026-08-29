import { cn } from "@/lib/utils";
import type { TokenStatus } from "@/lib/api/types";

/**
 * Token status, colour-coded semantically rather than decoratively:
 *
 *   armed     — the signal colour, because an armed token IS the product
 *               working. Deliberately not green: green reads "success,
 *               finished", whereas armed is a live, ongoing state. Its dot
 *               pulses slowly to say so.
 *   triggered — the same red as severity `critical`, so the dashboard and
 *               the event feed speak one language.
 *   disabled  — muted and low-contrast on purpose. A disabled token should
 *               recede; it's deliberately switched off.
 *
 * Every state carries a text label as well as a colour, so status is never
 * conveyed by hue alone.
 */
const STATUS_CONFIG: Record<
  TokenStatus,
  { label: string; className: string; dotClassName: string; pulse: boolean }
> = {
  armed: {
    label: "Armed",
    className: "border-signal/25 bg-signal-muted text-signal",
    dotClassName: "bg-signal",
    pulse: true,
  },
  triggered: {
    label: "Triggered",
    className:
      "border-status-triggered/30 bg-status-triggered-bg text-status-triggered",
    dotClassName: "bg-severity-critical",
    pulse: false,
  },
  disabled: {
    label: "Disabled",
    className:
      "border-status-disabled/25 bg-status-disabled-bg text-status-disabled",
    dotClassName: "bg-status-disabled",
    pulse: false,
  },
};

export function StatusBadge({
  status,
  className,
}: {
  status: TokenStatus;
  className?: string;
}) {
  const config = STATUS_CONFIG[status];

  return (
    <span
      className={cn(
        "inline-flex h-5 w-fit shrink-0 items-center gap-1.5 rounded-full border px-2 font-mono text-[11px] font-medium tracking-wide whitespace-nowrap",
        // Armed -> triggered is the one state change on this screen that
        // means something. Cross-fade it so the eye catches it.
        "transition-status",
        config.className,
        className,
      )}
    >
      <span className="relative flex size-1.5 shrink-0">
        {config.pulse && (
          <span
            aria-hidden
            className={cn(
              "animate-armed-pulse absolute inline-flex size-full rounded-full",
              config.dotClassName,
            )}
          />
        )}
        <span
          aria-hidden
          className={cn(
            "transition-status relative inline-flex size-1.5 rounded-full",
            config.dotClassName,
          )}
        />
      </span>
      {config.label}
    </span>
  );
}
