"use client";

import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { StatusBadge } from "@/components/shared/status-badge";
import { TokenStatusAction } from "@/components/dashboard/token-status-action";
import { formatDateTime, TOKEN_TYPE_META } from "@/lib/token-display";
import type { Token } from "@/lib/api/types";

export function TokenCard({ token }: { token: Token }) {
  const { label: typeLabel, icon: TypeIcon } = TOKEN_TYPE_META[token.type];

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div className="flex items-start gap-3">
          <div className="bg-muted flex size-9 shrink-0 items-center justify-center rounded-md">
            <TypeIcon className="text-muted-foreground size-4" />
          </div>
          <div className="flex flex-col gap-0.5">
            <Link
              href={`/tokens/${token.id}`}
              className="text-sm leading-none font-medium hover:underline"
            >
              {token.name}
            </Link>
            <span className="text-muted-foreground text-xs">{typeLabel}</span>
          </div>
        </div>
        <StatusBadge status={token.status} />
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
          <dt className="text-muted-foreground">Triggers</dt>
          <dd>{token.triggerCount}</dd>
          <dt className="text-muted-foreground">Last triggered</dt>
          <dd>
            {token.lastTriggeredAt ? formatDateTime(token.lastTriggeredAt) : "Never"}
          </dd>
        </dl>

        {token.tags.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {token.tags.map((tag) => (
              <Badge key={tag} variant="secondary" className="font-normal">
                {tag}
              </Badge>
            ))}
          </div>
        )}

        <div className="flex justify-end">
          <TokenStatusAction token={token} />
        </div>
      </CardContent>
    </Card>
  );
}
