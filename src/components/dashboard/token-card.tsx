"use client";

import Link from "next/link";

import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { StatusBadge } from "@/components/shared/status-badge";
import { TokenStatusAction } from "@/components/dashboard/token-status-action";
import { formatDateTime, TOKEN_TYPE_META } from "@/lib/token-display";
import { formatRelativeTime } from "@/lib/event-display";
import { cn } from "@/lib/utils";
import type { Token } from "@/lib/api/types";

export function TokenCard({ token }: { token: Token }) {
  const { label: typeLabel, icon: TypeIcon } = TOKEN_TYPE_META[token.type];
  const isTriggered = token.status === "triggered";
  const isDisabled = token.status === "disabled";

  return (
    <Card
      className={cn(
        "group relative gap-0 overflow-hidden transition-colors",
        // A triggered token is what needs attention, so it gets a coloured
        // edge rather than blending into the grid.
        isTriggered && "border-status-triggered/35",
        // A disabled token recedes — it is deliberately switched off.
        isDisabled && "opacity-70",
      )}
    >
      {isTriggered && (
        <span aria-hidden className="bg-severity-critical absolute inset-x-0 top-0 h-0.5" />
      )}

      {/*
        One `min-w-0` child, which then owns its own layout.

        CardHeader is a CSS *grid*, and grid items default to
        `min-width: auto` — they refuse to shrink below their content. Nesting
        the flex layout directly under it made the title row wider than the
        card, so the status badge was pushed outside `overflow-hidden` and
        disappeared entirely. `min-w-0` here is what re-enables shrinking.
      */}
      <CardHeader className="pb-4">
        <div className="flex min-w-0 flex-col gap-2.5">
          {/* The name gets the card's full width. Sharing a line with the
              badge left room for about three characters at card size, which
              is worse than useless — the name is what identifies the token. */}
          <div className="flex min-w-0 items-center gap-2.5">
            {/* The icon is the type indicator, so the type isn't repeated as
                text below — at card width that text crowded out the token id,
                which is the part you actually need to copy. `title` gives it
                on hover and the sr-only span gives it to screen readers. */}
            <span
              title={typeLabel}
              className={cn(
                "flex size-8 shrink-0 items-center justify-center rounded-md border",
                isTriggered
                  ? "border-status-triggered/25 bg-status-triggered-bg text-status-triggered"
                  : "bg-muted/60 text-muted-foreground border-transparent",
              )}
            >
              <TypeIcon className="size-4" />
              <span className="sr-only">{typeLabel}</span>
            </span>
            <Link
              href={`/tokens/${token.id}`}
              title={token.name}
              className="hover:text-signal min-w-0 truncate text-sm leading-tight font-medium transition-colors"
            >
              {token.name}
            </Link>
          </div>

          {/* Status sits on the meta line, where there's room for it. The
              meta text truncates; the badge never does. */}
          <div className="flex min-w-0 items-center justify-between gap-2">
            <p className="text-muted-foreground data-value min-w-0 truncate text-xs">
              {token.id}
            </p>
            <StatusBadge status={token.status} />
          </div>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-[5.5rem_1fr] gap-y-1.5 text-xs">
          <dt className="text-muted-foreground">Triggers</dt>
          <dd
            className={cn(
              "data-value",
              token.triggerCount > 0
                ? "text-status-triggered font-medium"
                : "text-muted-foreground",
            )}
          >
            {token.triggerCount}
          </dd>
          <dt className="text-muted-foreground">Last seen</dt>
          <dd
            className={cn("truncate", !token.lastTriggeredAt && "text-muted-foreground")}
            title={token.lastTriggeredAt ? formatDateTime(token.lastTriggeredAt) : undefined}
          >
            {/* Relative time scans far faster than a full timestamp at card
                size; the exact value is on hover and on the detail page. */}
            {token.lastTriggeredAt ? formatRelativeTime(token.lastTriggeredAt) : "Never"}
          </dd>
        </dl>

        {token.tags.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {token.tags.map((tag) => (
              <span
                key={tag}
                className="bg-muted/70 text-muted-foreground rounded px-1.5 py-0.5 font-mono text-[10px] tracking-wide"
              >
                {tag}
              </span>
            ))}
          </div>
        )}

        <div className="mt-auto flex justify-end border-t pt-3">
          <TokenStatusAction token={token} />
        </div>
      </CardContent>
    </Card>
  );
}
