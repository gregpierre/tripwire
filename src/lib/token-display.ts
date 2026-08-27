import { Database, FileText, Globe, KeyRound, type LucideIcon } from "lucide-react";

import type { Token, TokenType } from "@/lib/api/types";

export const TOKEN_TYPE_META: Record<
  TokenType,
  { label: string; icon: LucideIcon }
> = {
  "aws-access-key": { label: "AWS access key", icon: KeyRound },
  "database-row": { label: "Database row", icon: Database },
  "decoy-file": { label: "Decoy file", icon: FileText },
  "api-endpoint": { label: "API endpoint", icon: Globe },
};

/** e.g. "Aug 26, 2026, 7:41 PM" — used anywhere a token/event timestamp is shown. */
export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

/**
 * Flattens a token's type-specific `metadata` into label/value pairs for
 * display, so the detail page can render any token type without a switch
 * statement of its own. `fakeRecordPreview` and `headers`-shaped objects are
 * expanded one level so each field gets its own row instead of a JSON blob.
 */
export function getMetadataFields(token: Token): { label: string; value: string }[] {
  const { metadata } = token;

  switch (metadata.type) {
    case "aws-access-key":
      return [
        {
          label: "Mode",
          value:
            metadata.mode === "live"
              ? "Live (real IAM user, deny-all)"
              : "Simulated (inert, no AWS resources)",
        },
        { label: "Access key ID", value: metadata.accessKeyId },
        { label: "Region", value: metadata.region },
        { label: "Placement", value: metadata.placementHint },
      ];
    case "database-row":
      return [
        { label: "Table", value: metadata.tableName },
        ...Object.entries(metadata.fakeRecordPreview).map(([field, value]) => ({
          label: field,
          value,
        })),
        { label: "Placement", value: metadata.placementHint },
      ];
    case "decoy-file":
      return [
        { label: "File name", value: metadata.fileName },
        { label: "File size", value: formatBytes(metadata.fileSizeBytes) },
        { label: "Placement", value: metadata.placementHint },
      ];
    case "api-endpoint":
      return [
        { label: "Endpoint", value: metadata.endpointUrl },
        { label: "Method", value: metadata.method },
        { label: "Placement", value: metadata.placementHint },
      ];
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}
