"use client";

import Link from "next/link";
import { Bot } from "lucide-react";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { SeverityBadge } from "@/components/events/severity-badge";
import { buttonVariants } from "@/components/ui/button";
import { formatDateTime, TOKEN_TYPE_META } from "@/lib/token-display";
import { formatRelativeTime, isAutomatedAgent } from "@/lib/event-display";
import type { TriggerEvent } from "@/lib/api/types";

interface EventDetailSheetProps {
  event: TriggerEvent | null;
  onOpenChange: (open: boolean) => void;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_1fr] items-start gap-2 py-2">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="text-sm break-all">{children}</dd>
    </div>
  );
}

export function EventDetailSheet({ event, onOpenChange }: EventDetailSheetProps) {
  if (!event) return null;

  const { label: typeLabel } = TOKEN_TYPE_META[event.tokenType];
  const automated = isAutomatedAgent(event.userAgent);

  return (
    <Sheet open={event !== null} onOpenChange={onOpenChange}>
      <SheetContent className="overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            Trigger event
            <SeverityBadge severity={event.severity} />
          </SheetTitle>
          <SheetDescription>
            {formatDateTime(event.timestamp)} · {formatRelativeTime(event.timestamp)}
          </SheetDescription>
        </SheetHeader>

        <div className="px-4 pb-4">
          <dl className="divide-border divide-y">
            <Row label="Event ID">
              <span className="font-mono text-xs">{event.id}</span>
            </Row>
            <Row label="Token">
              <Link
                href={`/tokens/${event.tokenId}`}
                className="text-primary font-mono text-xs hover:underline"
              >
                {event.tokenId}
              </Link>
              <span className="text-muted-foreground ml-2 text-xs">{typeLabel}</span>
            </Row>
            <Row label="Source IP">
              <span className="font-mono text-xs">{event.sourceIp}</span>
            </Row>
            <Row label="Location">
              {event.geolocation.city}, {event.geolocation.country}
              <span className="text-muted-foreground ml-2 font-mono text-xs">
                {event.geolocation.lat.toFixed(4)}, {event.geolocation.lng.toFixed(4)}
              </span>
            </Row>
            <Row label="User agent">
              <span className="font-mono text-xs">{event.userAgent}</span>
              {automated && (
                <span className="text-muted-foreground mt-1 flex items-center gap-1 text-xs">
                  <Bot className="size-3" />
                  Automated tool, not a browser
                </span>
              )}
            </Row>
            {event.requestDetails && (
              <Row label="Request">
                <span className="font-mono text-xs">
                  {event.requestDetails.method} {event.requestDetails.path}
                </span>
                {event.requestDetails.headers && (
                  <pre className="bg-muted mt-2 overflow-x-auto rounded p-2 font-mono text-[11px]">
                    {Object.entries(event.requestDetails.headers)
                      .map(([k, v]) => `${k}: ${v}`)
                      .join("\n")}
                  </pre>
                )}
              </Row>
            )}
            <Row label="Alerts sent">
              {event.alertsSent.length > 0 ? event.alertsSent.join(", ") : "None"}
            </Row>
          </dl>

          <Link
            href={`/tokens/${event.tokenId}`}
            className={buttonVariants({ variant: "outline", size: "sm", className: "mt-4 w-full" })}
          >
            View this token
          </Link>
        </div>
      </SheetContent>
    </Sheet>
  );
}
