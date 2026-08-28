"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, Copy, Download, ShieldPlus, TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/shared/status-badge";
import { downloadDecoy } from "@/lib/api/tokens";
import { getArtifactFields, isInertAwsKey } from "@/lib/token-display";
import type { Token, TokenTypeInfo } from "@/lib/api/types";
import { TokenTypeIcon } from "@/components/shared/token-type-icon";

export function StepResult({
  token,
  info,
  onDeployAnother,
}: {
  token: Token;
  info?: TokenTypeInfo;
  onDeployAnother: () => void;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const fields = getArtifactFields(token);

  async function copy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      toast.success("Copied to clipboard");
      setTimeout(() => setCopied(null), 2000);
    } catch {
      toast.error("Couldn't copy — select and copy manually.");
    }
  }

  async function handleDownload() {
    try {
      const blob = await downloadDecoy(token);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = token.artifacts.filename ?? "decoy.txt";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success(`Downloaded ${token.artifacts.filename ?? "decoy file"}`);
    } catch {
      toast.error("Couldn't download the decoy file.");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="border-signal/30 bg-signal-muted flex items-center gap-3 rounded-lg border p-4">
        <span className="bg-signal/10 text-signal flex size-9 shrink-0 items-center justify-center rounded-md">
          <ShieldPlus className="size-4" />
        </span>
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium">{token.name} is deployed</span>
          <span className="text-muted-foreground text-xs">
            Plant it now, then check the dashboard once it&apos;s in place.
          </span>
        </div>
        <StatusBadge status={token.status} />
      </div>

      {isInertAwsKey(token) && (
        <div className="border-severity-warning/40 bg-severity-warning/10 flex items-start gap-2 rounded-lg border p-3 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" />
          <span>
            <strong className="font-medium">Simulated key.</strong> It looks real, but AWS has
            never heard of it — this token cannot fire.
          </span>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="eyebrow flex items-center gap-2">
            <TokenTypeIcon type={token.type} className="text-muted-foreground size-4" />
            {info?.label ?? "The bait"}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {token.artifacts.deploy_hint && (
            <p className="text-muted-foreground border-l-2 pl-3 text-sm leading-relaxed">
              {token.artifacts.deploy_hint}
            </p>
          )}

          {fields.map((field) => (
            <div key={field.label} className="flex flex-col gap-1.5">
              <span className="text-muted-foreground text-xs capitalize">
                {field.label}
                {field.sensitive && (
                  // A real HMAC key for the user's own application, unlike the
                  // bait, which is meant to be read.
                  <span className="ml-2 text-[11px]">— store this now, it is a real secret</span>
                )}
              </span>
              <pre className="bg-muted max-h-48 overflow-auto rounded-md p-3 font-mono text-xs whitespace-pre-wrap">
                {field.value}
              </pre>
              <Button
                variant="outline"
                size="sm"
                className="w-fit"
                onClick={() => copy(field.label, field.value)}
              >
                {copied === field.label ? <Check /> : <Copy />}
                {copied === field.label ? "Copied" : "Copy"}
              </Button>
            </div>
          ))}

          {token.type === "decoy_file" && (
            <Button variant="outline" size="sm" className="w-fit" onClick={handleDownload}>
              <Download />
              Download {token.artifacts.filename ?? "decoy file"}
            </Button>
          )}
        </CardContent>
      </Card>

      <div className="flex justify-between">
        <Button type="button" variant="outline" onClick={onDeployAnother}>
          Deploy another
        </Button>
        <Link href={`/tokens/${token.token_id}`} className={buttonVariants()}>
          View token
        </Link>
      </div>
    </div>
  );
}
