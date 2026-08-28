"use client";

import { Bot } from "lucide-react";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SeverityBadge } from "@/components/events/severity-badge";
import { TOKEN_TYPE_META, formatDateTime } from "@/lib/token-display";
import {
  formatRelativeTime,
  isAutomatedAgent,
  shortenUserAgent,
} from "@/lib/event-display";
import type { TriggerEvent } from "@/lib/api/types";

interface EventTableProps {
  events: TriggerEvent[];
  onSelect: (event: TriggerEvent) => void;
}

export function EventTable({ events, onSelect }: EventTableProps) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>When</TableHead>
            <TableHead>Severity</TableHead>
            <TableHead>Token</TableHead>
            <TableHead>Source</TableHead>
            <TableHead>Agent</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {events.map((event) => {
            const { icon: TypeIcon } = TOKEN_TYPE_META[event.tokenType];
            return (
              <TableRow
                key={event.id}
                tabIndex={0}
                role="button"
                aria-label={`Event ${event.id}, ${event.severity}, from ${event.geolocation.city}`}
                onClick={() => onSelect(event)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelect(event);
                  }
                }}
                className="focus-visible:ring-ring/50 cursor-pointer focus-visible:ring-2 focus-visible:outline-none"
              >
                <TableCell className="whitespace-nowrap">
                  <div className="flex flex-col">
                    <span className="text-sm">{formatRelativeTime(event.timestamp)}</span>
                    <span className="text-muted-foreground font-mono text-[11px]">
                      {formatDateTime(event.timestamp)}
                    </span>
                  </div>
                </TableCell>
                <TableCell>
                  <SeverityBadge severity={event.severity} />
                </TableCell>
                <TableCell>
                  <span className="flex items-center gap-1.5">
                    <TypeIcon className="text-muted-foreground size-3.5 shrink-0" />
                    <span className="font-mono text-xs">{event.tokenId}</span>
                  </span>
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <div className="flex flex-col">
                    <span className="font-mono text-xs">{event.sourceIp}</span>
                    <span className="text-muted-foreground text-[11px]">
                      {event.geolocation.city}, {event.geolocation.countryCode}
                    </span>
                  </div>
                </TableCell>
                <TableCell>
                  <span className="flex items-center gap-1.5">
                    {isAutomatedAgent(event.userAgent) && (
                      <Bot
                        className="text-muted-foreground size-3.5 shrink-0"
                        aria-label="Automated tool"
                      />
                    )}
                    <span className="font-mono text-xs">
                      {shortenUserAgent(event.userAgent)}
                    </span>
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
