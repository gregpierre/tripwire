"use client";

import type React from "react";

import Link from "next/link";
import { TriangleAlert } from "lucide-react";

import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { StatusBadge } from "@/components/shared/status-badge";
import { TokenStatusAction } from "@/components/dashboard/token-status-action";
import { isInertAwsKey, tokenTypeLabel } from "@/lib/token-display";
import { formatRelativeTime } from "@/lib/event-display";
import { cn } from "@/lib/utils";
import type { Token, TokenTypesResponse } from "@/lib/api/types";
import { TokenTypeIcon } from "@/components/shared/token-type-icon";

export function TokenCard({
  token,
  catalogue,
  index = 0,
}: {
  token: Token;
  catalogue?: TokenTypesResponse;
  /** Position in the list, used only to stagger the entrance. */
  index?: number;
}) {
  const typeLabel = tokenTypeLabel(token.type, catalogue);
  const isTriggered = token.status === "triggered";
  const isDisabled = token.status === "disabled";
  const inert = isInertAwsKey(token);

  return (
    <Card
      style={{ "--enter-delay": `${Math.min(index, 8) * 25}ms` } as React.CSSProperties}
      className={cn(
        "group animate-enter transition-surface relative gap-0 overflow-hidden",
        // Lifts very slightly on hover so a card reads as reachable. The
        // border carries most of the signal; the shadow is nearly subliminal.
        "hover:border-border hover:shadow-sm",
        isTriggered && "border-status-triggered/35",
        isDisabled && "opacity-70",
      )}
    >
      {isTriggered && (
        <span aria-hidden className="bg-severity-critical absolute inset-x-0 top-0 h-0.5" />
      )}

      <CardHeader className="pb-4">
        {/* One min-w-0 child: CardHeader is a grid, and grid items refuse to
            shrink below their content, which pushes the badge out of the card. */}
        <div className="flex min-w-0 flex-col gap-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              title={typeLabel}
              className={cn(
                "transition-status flex size-8 shrink-0 items-center justify-center rounded-md border",
                isTriggered
                  ? "border-status-triggered/25 bg-status-triggered-bg text-status-triggered"
                  : "bg-muted/60 text-muted-foreground border-transparent",
              )}
            >
              <TokenTypeIcon type={token.type} className="size-4" />
              <span className="sr-only">{typeLabel}</span>
            </span>
            <Link
              href={`/tokens/${token.token_id}`}
              title={token.name}
              className="hover:text-signal min-w-0 truncate text-sm leading-tight font-medium transition-colors"
            >
              {token.name}
            </Link>
          </div>

          <div className="flex min-w-0 items-center justify-between gap-2">
            <p className="text-muted-foreground data-value min-w-0 truncate text-xs">
              {token.token_id}
            </p>
            <StatusBadge status={token.status} />
          </div>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {/*
          A simulated AWS key looks real but AWS has never heard of it, so it
          can never fire. Saying so on the card is not optional — a token that
          silently cannot work is worse than no token.
        */}
        {inert && (
          <p className="text-muted-foreground flex items-start gap-1.5 rounded-md border border-dashed px-2 py-1.5 text-[11px] leading-snug">
            <TriangleAlert className="mt-0.5 size-3 shrink-0" />
            Simulated key — looks real, but will never fire.
          </p>
        )}

        <dl className="grid grid-cols-[5.5rem_1fr] gap-y-1.5 text-xs">
          <dt className="text-muted-foreground">Triggers</dt>
          <dd
            className={cn(
              "data-value",
              token.trigger_count > 0
                ? "text-status-triggered font-medium"
                : "text-muted-foreground",
            )}
          >
            {token.trigger_count}
          </dd>
          <dt className="text-muted-foreground">Last seen</dt>
          <dd className={cn("truncate", !token.last_triggered_at && "text-muted-foreground")}>
            {token.last_triggered_at ? formatRelativeTime(token.last_triggered_at) : "Never"}
          </dd>
        </dl>

        {token.placement && (
          <p
            className="text-muted-foreground truncate text-[11px]"
            title={token.placement}
          >
            {/* The first thing in every alert — at 3am this is the answer to
                "where did I put this". */}
            Planted: <span className="data-value">{token.placement}</span>
          </p>
        )}

        <div className="mt-auto flex justify-end border-t pt-3">
          <TokenStatusAction token={token} />
        </div>
      </CardContent>
    </Card>
  );
}
