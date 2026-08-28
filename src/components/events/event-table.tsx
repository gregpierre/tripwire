"use client";

import { Bot, BellOff } from "lucide-react";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ClassificationBadge } from "@/components/events/classification-badge";
import { SeverityBadge } from "@/components/events/severity-badge";
import {
  clientLabel,
  formatLocation,
  formatRelativeTime,
  formatTimestamp,
  hasLocation,
  isAutomatedClient,
  isBenign,
} from "@/lib/event-display";
import { cn } from "@/lib/utils";
import type { TriggerEvent } from "@/lib/api/types";
import { TokenTypeIcon } from "@/components/shared/token-type-icon";

interface EventTableProps {
  events: TriggerEvent[];
  onSelect: (event: TriggerEvent) => void;
  /** On a token-scoped feed every row repeats the same id — pure noise. */
  hideTokenColumn?: boolean;
}

export function EventTable({ events, onSelect, hideTokenColumn }: EventTableProps) {
  return (
    <div className="overflow-x-auto rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>When</TableHead>
            <TableHead>Severity</TableHead>
            <TableHead>Classification</TableHead>
            {!hideTokenColumn && <TableHead>Token</TableHead>}
            <TableHead>Source</TableHead>
            <TableHead>Client</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {events.map((event) => {
            const benign = isBenign(event.classification);

            return (
              <TableRow
                key={event.event_id}
                tabIndex={0}
                role="button"
                aria-label={`Event ${event.event_id}, severity ${event.severity}, ${event.classification}, from ${formatLocation(event.geo)}`}
                onClick={() => onSelect(event)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelect(event);
                  }
                }}
                className={cn(
                  "focus-visible:ring-ring/50 cursor-pointer focus-visible:ring-2 focus-visible:outline-none",
                  // Noise the system caught on purpose recedes — visible, but
                  // never competing with a real signal for attention.
                  benign && "opacity-60",
                )}
              >
                <TableCell className="whitespace-nowrap">
                  <div className="flex flex-col">
                    <span className="text-sm">{formatRelativeTime(event.ts)}</span>
                    <span className="text-muted-foreground data-value text-[11px]">
                      {formatTimestamp(event.ts)}
                    </span>
                  </div>
                </TableCell>

                <TableCell>
                  <span className="flex items-center gap-1.5">
                    <SeverityBadge severity={event.severity} />
                    {!event.alerted && (
                      <BellOff
                        className="text-muted-foreground/70 size-3.5 shrink-0"
                        aria-label={event.suppression_reason ?? "No alert sent"}
                      />
                    )}
                  </span>
                </TableCell>

                <TableCell>
                  <ClassificationBadge classification={event.classification} />
                </TableCell>

                {!hideTokenColumn && (
                  <TableCell>
                    <span className="flex items-center gap-1.5">
                      <TokenTypeIcon type={event.token_type} className="text-muted-foreground size-3.5 shrink-0" />
                      <span className="data-value text-xs">{event.token_id}</span>
                    </span>
                  </TableCell>
                )}

                <TableCell className="whitespace-nowrap">
                  <div className="flex flex-col">
                    <span className="data-value text-xs">{event.source_ip}</span>
                    <span className="text-muted-foreground text-[11px]">
                      {hasLocation(event.geo) ? formatLocation(event.geo) : "No location"}
                    </span>
                  </div>
                </TableCell>

                <TableCell>
                  <span className="flex items-center gap-1.5">
                    {isAutomatedClient(event) && (
                      <Bot
                        className="text-muted-foreground size-3.5 shrink-0"
                        aria-label="Automated tool"
                      />
                    )}
                    {/* Attacker-controlled — rendered as text, never HTML. */}
                    <span className="data-value text-xs">{clientLabel(event)}</span>
                  </span>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
