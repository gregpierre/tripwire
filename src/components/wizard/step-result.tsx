"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, Copy, Download, ShieldPlus } from "lucide-react";
import { toast } from "sonner";

import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/shared/status-badge";
import { TOKEN_TYPE_META } from "@/lib/token-display";
import type { DeployTokenResponse } from "@/lib/api/types";

/**
 * Builds a file client-side and triggers a save-as, entirely in the browser.
 *
 * This is the mock layer's actual download mechanism — see the extended note
 * in PROJECT_SPEC.md and docs/architecture/mock-api-contract.md on why
 * `DeployTokenResponse.downloadUrl` doesn't exist: a Route Handler can't see
 * state that only ever lived in this browser tab, since `deployToken()` runs
 * client-side. This only works once, right now, from data already in hand —
 * which is exactly what's needed here.
 */
function downloadTextFile(fileName: string, content: string) {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

interface StepResultProps {
  result: DeployTokenResponse;
  onDeployAnother: () => void;
}

export function StepResult({ result, onDeployAnother }: StepResultProps) {
  const [copied, setCopied] = useState(false);
  const { token, snippet } = result;
  const { label: typeLabel, icon: TypeIcon } = TOKEN_TYPE_META[token.type];

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      toast.success("Copied to clipboard");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy — select and copy the text manually.");
    }
  }

  function handleDownload() {
    if (token.metadata.type !== "decoy-file") return;
    downloadTextFile(token.metadata.fileName, snippet);
    toast.success(`Downloaded ${token.metadata.fileName}`);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3 rounded-lg border border-emerald-600/30 bg-emerald-500/5 p-4 dark:border-emerald-400/30 dark:bg-emerald-500/10">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-emerald-600/10 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-400">
          <ShieldPlus className="size-4" />
        </div>
        <div className="flex flex-col">
          <span className="text-sm font-medium">{token.name} is deployed</span>
          <span className="text-muted-foreground text-xs">
            Plant it now, then check the dashboard once it&apos;s in place.
          </span>
        </div>
        <StatusBadge status={token.status} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <TypeIcon className="text-muted-foreground size-4" />
            {typeLabel} — {token.metadata.type === "decoy-file" ? token.metadata.fileName : "artifact to plant"}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <pre className="bg-muted overflow-x-auto rounded-md p-3 font-mono text-xs whitespace-pre-wrap">
            {snippet}
          </pre>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={handleCopy}>
              {copied ? <Check /> : <Copy />}
              {copied ? "Copied" : "Copy"}
            </Button>
            {token.metadata.type === "decoy-file" && (
              <Button type="button" variant="outline" size="sm" onClick={handleDownload}>
                <Download />
                Download {token.metadata.fileName}
              </Button>
            )}
          </div>
          {token.metadata.type === "decoy-file" && (
            <p className="text-muted-foreground text-xs">
              Download this now — the file only exists in this browser tab and can&apos;t be
              re-downloaded later from the dashboard.
            </p>
          )}
        </CardContent>
      </Card>

      <div className="flex justify-between">
        <Button type="button" variant="outline" onClick={onDeployAnother}>
          Deploy another
        </Button>
        <Link href={`/tokens/${token.id}`} className={buttonVariants()}>
          View token
        </Link>
      </div>
    </div>
  );
}
