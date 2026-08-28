"use client";

import Link from "next/link";
import { ArrowLeft, TriangleAlert } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { TokenDetailSkeleton } from "@/components/shared/loading-skeletons";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { TokenStatusAction } from "@/components/dashboard/token-status-action";
import { EventFeed } from "@/components/events/event-feed";
import { useToken } from "@/hooks/use-tokens";
import { ApiError } from "@/lib/api/types";
import { formatDateTime, getMetadataFields, TOKEN_TYPE_META } from "@/lib/token-display";

export function TokenDetailView({ tokenId }: { tokenId: string }) {
  const { data, isLoading, isError, error, refetch } = useToken(tokenId);

  if (isLoading) {
    return <TokenDetailSkeleton />;
  }

  if (isError) {
    const notFound = error instanceof ApiError && error.status === 404;
    return (
      <EmptyState
        icon={TriangleAlert}
        tone="alert"
        title={notFound ? "Token not found" : "Couldn't load this token"}
        description={
          notFound
            ? "This token doesn't exist, or it belongs to a different account. Those two cases look identical on purpose — telling them apart would let someone probe for valid token IDs."
            : "The request failed before it reached this token's record."
        }
        action={
          notFound ? (
            <Link href="/dashboard" className={buttonVariants({ variant: "outline", size: "sm" })}>
              Back to dashboard
            </Link>
          ) : (
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              Try again
            </Button>
          )
        }
      />
    );
  }

  // Unreachable in practice (isLoading/isError cover pending and failure),
  // but keeps TypeScript happy that `data` is defined below without a
  // non-null assertion.
  if (!data) return null;

  const token = data.token;
  const { label: typeLabel, icon: TypeIcon } = TOKEN_TYPE_META[token.type];

  return (
    <div className="flex flex-col gap-4">
      <Link
        href="/dashboard"
        className="text-muted-foreground flex w-fit items-center gap-1 text-sm hover:underline"
      >
        <ArrowLeft className="size-3.5" />
        Back to dashboard
      </Link>

      <PageHeader
        title={token.name}
        description={typeLabel}
        actions={
          <>
            <StatusBadge status={token.status} />
            <TokenStatusAction token={token} />
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="eyebrow flex items-center gap-2">
              <TypeIcon className="text-muted-foreground size-4" />
              Token details
            </CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-1 gap-x-4 gap-y-3 text-sm sm:grid-cols-[max-content_1fr]">
              {getMetadataFields(token).map((field) => (
                <div key={field.label} className="contents">
                  <dt className="text-muted-foreground capitalize">{field.label}</dt>
                  <dd className="data-value text-xs break-all sm:text-sm">{field.value}</dd>
                </div>
              ))}
            </dl>

            {token.tags.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-1">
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
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="eyebrow">Activity</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-1 gap-3 text-sm">
              <div>
                <dt className="text-muted-foreground text-xs">Triggers</dt>
                <dd className="data-value text-2xl leading-none font-semibold">{token.triggerCount}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground text-xs">Last triggered</dt>
                <dd>
                  {token.lastTriggeredAt ? formatDateTime(token.lastTriggeredAt) : "Never"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground text-xs">Deployed</dt>
                <dd>{formatDateTime(token.createdAt)}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      </div>

      {/* Same feed component as /events, scoped to this token. */}
      <section className="flex flex-col gap-3">
        <h2 className="eyebrow">Trigger history</h2>
        <EventFeed tokenId={token.id} />
      </section>
    </div>
  );
}
