import {
  Database,
  FileText,
  Globe,
  Image as ImageIcon,
  KeyRound,
  Mail,
  Network,
  Radar,
  Webhook,
  type LucideIcon,
} from "lucide-react";

import type { Token, TokenType, TokenTypesResponse } from "@/lib/api/types";
import { formatTimestamp } from "@/lib/event-display";

/**
 * Icons for the nine token types.
 *
 * Icons only — the *labels* come from `GET /api/token-types`, which exists so
 * the wizard and the generator can't drift. Anything that needs a human name
 * should read the catalogue, not hardcode one here.
 */
export const TOKEN_TYPE_ICONS: Record<TokenType, LucideIcon> = {
  aws_keys: KeyRound,
  api_key: Webhook,
  canary_url: Globe,
  web_bug: ImageIcon,
  decoy_file: FileText,
  db_row: Database,
  honey_email: Mail,
  dns_token: Network,
  fake_endpoint: Radar,
};

export function tokenTypeIcon(type: TokenType | string): LucideIcon {
  return TOKEN_TYPE_ICONS[type as TokenType] ?? Radar;
}

/**
 * Human label for a token type.
 *
 * Falls back to de-snake-casing the raw type so a type the backend adds
 * before the frontend knows about it still renders something sensible rather
 * than blank.
 */
export function tokenTypeLabel(
  type: TokenType | string,
  catalogue?: TokenTypesResponse,
): string {
  const fromCatalogue = catalogue?.types?.[type]?.label;
  if (fromCatalogue) return fromCatalogue;
  return type.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

export { formatTimestamp as formatDateTime };

export interface MetadataField {
  label: string;
  value: string;
  /** Long generated values render in a scrollable block rather than a row. */
  block?: boolean;
  /** A real secret for the user's own app — worth a copy-once affordance. */
  sensitive?: boolean;
}

const ARTIFACT_LABELS: Record<string, string> = {
  aws_access_key_id: "Access key ID",
  aws_secret_access_key: "Secret access key",
  credentials_file: "Credentials file",
  mode: "Mode",
  api_key: "API key",
  api_base_url: "API base URL",
  example: "Example",
  url: "URL",
  image_url: "Image URL",
  html_snippet: "HTML snippet",
  format: "Format",
  filename: "File name",
  content_type: "Content type",
  preview: "Preview",
  content: "Contents",
  download_url: "Download URL",
  email: "Email",
  password_hash: "Password hash",
  profile_url: "Profile URL",
  sql: "SQL",
  email_address: "Email address",
  hostname: "Hostname",
  path: "Path",
  ingest_url: "Ingest URL",
  ingest_secret: "Ingest secret",
  signature_header: "Signature header",
};

/** Values shown in a scrollable block instead of a single-line row. */
const BLOCK_FIELDS = new Set([
  "credentials_file",
  "content",
  "preview",
  "sql",
  "html_snippet",
  "example",
]);

/** `deploy_hint` is surfaced separately and prominently, so it's excluded. */
const EXCLUDED = new Set(["deploy_hint"]);

/**
 * Flattens a token's type-specific `artifacts` into display rows, so the
 * detail page renders any of the nine types without a switch of its own.
 */
export function getArtifactFields(token: Token): MetadataField[] {
  return Object.entries(token.artifacts)
    .filter(([key, value]) => !EXCLUDED.has(key) && value !== undefined && value !== null)
    .map(([key, value]) => ({
      label: ARTIFACT_LABELS[key] ?? key.replace(/_/g, " "),
      value: String(value),
      block: BLOCK_FIELDS.has(key),
      // The ingest secret is a real HMAC key for the customer's own
      // application — unlike the bait, which is meant to be read.
      sensitive: key === "ingest_secret",
    }));
}

/**
 * True when this token is an AWS key that can never actually fire.
 *
 * `simulated` mode produces a key that looks real but AWS has never heard of,
 * so CloudTrail will never see it used. The UI has to say so plainly: a token
 * that silently cannot work is worse than no token at all.
 */
export function isInertAwsKey(token: Token): boolean {
  return token.type === "aws_keys" && token.artifacts.mode === "simulated";
}
