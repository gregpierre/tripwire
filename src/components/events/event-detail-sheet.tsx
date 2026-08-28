"use client";

import Link from "next/link";
import { BellOff, Bot } from "lucide-react";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { buttonVariants } from "@/components/ui/button";
import { ClassificationBadge } from "@/components/events/classification-badge";
import { SeverityBadge } from "@/components/events/severity-badge";
import { tokenTypeLabel } from "@/lib/token-display";
import {
  clientLabel,
  CLASSIFICATION_META,
  evidenceSummary,
  formatLocation,
  formatRelativeTime,
  formatTimestamp,
  hasLocation,
  isAutomatedClient,
} from "@/lib/event-display";
import type { TriggerEvent } from "@/lib/api/types";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_1fr] items-start gap-2 py-2">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="min-w-0 text-sm break-words">{children}</dd>
    </div>
  );
}

export function EventDetailSheet({
  event,
  onOpenChange,
}: {
  event: TriggerEvent | null;
  onOpenChange: (open: boolean) => void;
}) {
  if (!event) return null;

  const evidence = evidenceSummary(event.evidence);

  return (
    <Sheet open onOpenChange={onOpenChange}>
      <SheetContent className="overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="flex flex-wrap items-center gap-2">
            Trigger event
            <SeverityBadge severity={event.severity} />
            <ClassificationBadge classification={event.classification} />
          </SheetTitle>
          <SheetDescription>
            {formatTimestamp(event.ts)} · {formatRelativeTime(event.ts)}
          </SheetDescription>
        </SheetHeader>

        <div className="px-4 pb-4">
          {/*
            The score on its own is a number; the reasons are the argument for
            it. Showing them is the difference between "trust us, 92" and a
            claim the user can actually evaluate.
          */}
          {event.reasons.length > 0 && (
            <div className="border-signal/20 bg-signal-muted mb-4 rounded-lg border p-3">
              <p className="eyebrow mb-1.5">Why this score</p>
              <ul className="flex list-disc flex-col gap-1 pl-4 text-sm">
                {event.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
          )}

          {/* If no alert went out, say why — otherwise users think alerting is broken. */}
          {!event.alerted && (
            <div className="text-muted-foreground mb-4 flex items-start gap-2 rounded-lg border border-dashed p-3 text-xs">
              <BellOff className="mt-0.5 size-3.5 shrink-0" />
              <span>
                No alert was sent.
                {event.suppression_reason ? ` ${event.suppression_reason}` : ""}
              </span>
            </div>
          )}

          <dl className="divide-border divide-y">
            <Row label="Event ID">
              <span className="data-value text-xs">{event.event_id}</span>
            </Row>
            <Row label="Token">
              <Link
                href={`/tokens/${event.token_id}`}
                className="text-signal data-value text-xs hover:underline"
              >
                {event.token_id}
              </Link>
              <span className="text-muted-foreground ml-2 text-xs">
                {tokenTypeLabel(event.token_type)}
              </span>
            </Row>
            <Row label="Vector">
              <span className="data-value text-xs">{event.vector}</span>
            </Row>
            <Row label="Classification">
              {CLASSIFICATION_META[event.classification].description}
            </Row>
            <Row label="Source IP">
              <span className="data-value text-xs">{event.source_ip}</span>
            </Row>
            <Row label="Location">
              {hasLocation(event.geo) ? (
                <>
                  {formatLocation(event.geo)}
                  {event.geo.org && (
                    <span className="text-muted-foreground ml-2 text-xs">{event.geo.org}</span>
                  )}
                </>
              ) : (
                <span className="text-muted-foreground">
                  Not resolved — geolocation is off, or the source is a private address.
                </span>
              )}
            </Row>
            <Row label="Client">
              {/* Attacker-controlled: rendered as text, never HTML. */}
              <span className="data-value text-xs">{event.user_agent || "—"}</span>
              {isAutomatedClient(event) && (
                <span className="text-muted-foreground mt-1 flex items-center gap-1 text-xs">
                  <Bot className="size-3" />
                  Automated tool ({clientLabel(event)}), not a browser
                </span>
              )}
            </Row>
            {evidence && (
              <Row label="Evidence">
                <span className="data-value text-xs">{evidence}</span>
                {event.evidence?.headers && (
                  <pre className="bg-muted mt-2 max-h-40 overflow-auto rounded p-2 font-mono text-[11px] whitespace-pre-wrap">
                    {Object.entries(event.evidence.headers)
                      .map(([k, v]) => `${k}: ${v}`)
                      .join("\n")}
                  </pre>
                )}
              </Row>
            )}
          </dl>

          <Link
            href={`/tokens/${event.token_id}`}
            className={buttonVariants({ variant: "outline", size: "sm", className: "mt-4 w-full" })}
          >
            View this token
          </Link>
        </div>
      </SheetContent>
    </Sheet>
  );
}
