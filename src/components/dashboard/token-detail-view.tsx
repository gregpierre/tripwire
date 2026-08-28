"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, Check, Copy, Download, TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { TokenDetailSkeleton } from "@/components/shared/loading-skeletons";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { TokenStatusAction } from "@/components/dashboard/token-status-action";
import { EventFeed } from "@/components/events/event-feed";
import { useToken, useTokenTypes } from "@/hooks/use-tokens";
import { downloadDecoy } from "@/lib/api/tokens";
import { ApiError } from "@/lib/api/types";
import {
  getArtifactFields,
  isInertAwsKey,
  tokenTypeLabel,
} from "@/lib/token-display";
import { formatTimestamp } from "@/lib/event-display";
import { TokenTypeIcon } from "@/components/shared/token-type-icon";

export function TokenDetailView({ tokenId }: { tokenId: string }) {
  const { data: token, isLoading, isError, error, refetch } = useToken(tokenId);
  const { data: catalogue } = useTokenTypes();
  const [copied, setCopied] = useState<string | null>(null);

  if (isLoading) return <TokenDetailSkeleton />;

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

  if (!token) return null;

  const typeLabel = tokenTypeLabel(token.type, catalogue);
  const fields = getArtifactFields(token);
  const isDecoyFile = token.type === "decoy_file";

  async function copy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      toast.error("Couldn't copy — select and copy manually.");
    }
  }

  async function handleDownload() {
    if (!token) return;
    try {
      // The real download route is authenticated, so a plain <a href> can't
      // work — the browser wouldn't send the bearer token. Fetch a blob.
      const blob = await downloadDecoy(token);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = token.artifacts.filename ?? "decoy.txt";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Couldn't download the decoy file.");
    }
  }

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
        eyebrow={typeLabel}
        title={token.name}
        description={token.description || undefined}
        actions={
          <>
            <StatusBadge status={token.status} />
            <TokenStatusAction token={token} />
          </>
        }
      />

      {isInertAwsKey(token) && (
        <div className="border-severity-warning/40 bg-severity-warning/10 flex items-start gap-2 rounded-lg border p-3 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" />
          <span>
            <strong className="font-medium">This key is simulated.</strong> It looks real, but
            AWS has never heard of it — CloudTrail will never see it used, so this token
            cannot fire. Use <span className="data-value">live</span> mode for real detection.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="eyebrow flex items-center gap-2">
              <TokenTypeIcon type={token.type} className="text-muted-foreground size-4" />
              The bait
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {token.artifacts.deploy_hint && (
              <p className="text-muted-foreground border-l-2 pl-3 text-sm leading-relaxed">
                {token.artifacts.deploy_hint}
              </p>
            )}

            <dl className="flex flex-col gap-3 text-sm">
              {fields.map((field) =>
                field.block ? (
                  <div key={field.label} className="flex flex-col gap-1.5">
                    <dt className="text-muted-foreground text-xs capitalize">{field.label}</dt>
                    <dd>
                      <pre className="bg-muted max-h-56 overflow-auto rounded-md p-3 font-mono text-xs whitespace-pre-wrap">
                        {field.value}
                      </pre>
                      <Button
                        variant="outline"
                        size="sm"
                        className="mt-2"
                        onClick={() => copy(field.label, field.value)}
                      >
                        {copied === field.label ? <Check /> : <Copy />}
                        {copied === field.label ? "Copied" : "Copy"}
                      </Button>
                    </dd>
                  </div>
                ) : (
                  <div key={field.label} className="grid grid-cols-[9rem_1fr] items-start gap-3">
                    <dt className="text-muted-foreground text-xs capitalize">{field.label}</dt>
                    <dd className="data-value min-w-0 text-xs break-all">{field.value}</dd>
                  </div>
                ),
              )}
            </dl>

            {isDecoyFile && (
              <Button variant="outline" size="sm" className="w-fit" onClick={handleDownload}>
                <Download />
                Download {token.artifacts.filename ?? "decoy file"}
              </Button>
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
                <dd className="data-value text-2xl leading-none font-semibold">
                  {token.trigger_count}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground text-xs">Last triggered</dt>
                <dd>
                  {token.last_triggered_at ? formatTimestamp(token.last_triggered_at) : "Never"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground text-xs">Deployed</dt>
                <dd>{formatTimestamp(token.created_at)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground text-xs">Planted at</dt>
                <dd className="data-value text-xs break-all">{token.placement || "—"}</dd>
              </div>
              {token.ignore_sources.length > 0 && (
                <div>
                  <dt className="text-muted-foreground text-xs">Ignored sources</dt>
                  <dd className="data-value text-xs">{token.ignore_sources.join(", ")}</dd>
                </div>
              )}
            </dl>
          </CardContent>
        </Card>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="eyebrow">Trigger history</h2>
        <EventFeed tokenId={token.token_id} />
      </section>
    </div>
  );
}
