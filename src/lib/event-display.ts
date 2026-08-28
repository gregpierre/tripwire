import type {
  Classification,
  Evidence,
  Geo,
  SeverityBand,
  TriggerEvent,
} from "@/lib/api/types";
import { severityBand } from "@/lib/api/types";

/**
 * Presentation helpers for trigger events.
 *
 * Two independent axes, and conflating them is the easy mistake:
 *
 *   severity (0-100) — how bad this would be if real.
 *   classification   — what the backend thinks it actually was.
 *
 * A `crawler` event can still score highly; it is still not worth waking
 * anyone. Colour follows severity; prominence follows classification.
 */

export const SEVERITY_META: Record<
  SeverityBand,
  { label: string; badgeClass: string; chartColor: string }
> = {
  critical: {
    label: "Critical",
    badgeClass:
      "border-severity-critical/30 bg-severity-critical/10 text-severity-critical",
    chartColor: "var(--color-severity-critical)",
  },
  high: {
    label: "High",
    badgeClass:
      "border-severity-critical/25 bg-severity-critical/[0.07] text-severity-critical",
    chartColor: "var(--color-severity-critical)",
  },
  medium: {
    label: "Medium",
    badgeClass:
      "border-severity-warning/40 bg-severity-warning/10 text-amber-700 dark:text-amber-400",
    chartColor: "var(--color-severity-warning)",
  },
  low: {
    label: "Low",
    badgeClass: "border-border text-muted-foreground",
    chartColor: "var(--color-severity-info)",
  },
};

/** Most- to least-urgent, so legends and filters agree. */
export const SEVERITY_BANDS: SeverityBand[] = ["critical", "high", "medium", "low"];

/**
 * The five classifications, ordered by how much attention they deserve.
 *
 * Everything below `scanner` is noise the system caught deliberately. The API
 * docs are explicit that it should be de-emphasised, never hidden — seeing
 * "we suppressed 40 Slack unfurls" is what makes the suppression credible.
 */
export const CLASSIFICATION_META: Record<
  Classification,
  { label: string; description: string; benign: boolean }
> = {
  suspect: {
    label: "Suspect",
    description: "Unattributed — no known crawler, preview bot or scanner signature.",
    benign: false,
  },
  scanner: {
    label: "Scanner",
    description: "Matched a known scanning tool or mass-probe signature.",
    benign: false,
  },
  crawler: {
    label: "Crawler",
    description: "A search engine or archiver indexing the URL.",
    benign: true,
  },
  link_preview: {
    label: "Link preview",
    description: "A chat or mail client unfurling the link — often a colleague pasting it.",
    benign: true,
  },
  self_test: {
    label: "Self test",
    description: "Came from an address you listed in the token's ignore sources.",
    benign: true,
  },
};

export const CLASSIFICATION_ORDER: Classification[] = [
  "suspect",
  "scanner",
  "crawler",
  "link_preview",
  "self_test",
];

export function isBenign(classification: Classification): boolean {
  return CLASSIFICATION_META[classification].benign;
}

export { severityBand };

/** e.g. "Critical · 92" — band plus the raw score, since the number is the argument. */
export function severityLabel(severity: number): string {
  return `${SEVERITY_META[severityBand(severity)].label} · ${severity}`;
}

// ---------------------------------------------------------------------------
// Geo
// ---------------------------------------------------------------------------

/**
 * True when geolocation told us nothing.
 *
 * The backend returns an all-null Geo object (not `null`) when the provider
 * is off or the source is a private address, so checking the object for
 * existence is not enough — you have to check the fields.
 */
export function hasLocation(geo: Geo | null | undefined): geo is Geo & { lat: number; lon: number } {
  return typeof geo?.lat === "number" && typeof geo?.lon === "number";
}

/** "Frankfurt, Germany" · "Germany" · "Unknown location". */
export function formatLocation(geo: Geo | null | undefined): string {
  if (!geo) return "Unknown location";
  const parts = [geo.city, geo.country].filter(Boolean);
  return parts.length ? parts.join(", ") : "Unknown location";
}

// ---------------------------------------------------------------------------
// User agents
// ---------------------------------------------------------------------------

/**
 * A readable name for the client that tripped the token.
 *
 * Prefers the backend's own parse (`evidence.client`), which is far more
 * reliable than re-parsing the raw string here, and falls back to trimming
 * the UA only when the backend didn't supply one.
 */
export function clientLabel(event: TriggerEvent): string {
  const parsed = event.evidence?.client;
  if (parsed?.client) return parsed.client;

  const ua = event.user_agent ?? "";
  if (!ua) return "unknown";
  return ua.length > 32 ? `${ua.slice(0, 32)}…` : ua;
}

/** Whether a tool rather than a person's browser made the request. */
export function isAutomatedClient(event: TriggerEvent): boolean {
  return event.evidence?.client?.kind === "tool";
}

// ---------------------------------------------------------------------------
// Time (backend sends Unix epoch SECONDS as floats)
// ---------------------------------------------------------------------------

export function epochToDate(ts: number): Date {
  return new Date(ts * 1000);
}

export function formatTimestamp(ts: number): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(epochToDate(ts));
}

/** "3 hours ago" / "12 days ago". */
export function formatRelativeTime(ts: number, now: Date = new Date()): string {
  const seconds = Math.round((now.getTime() - ts * 1000) / 1000);
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

  const divisions: [number, Intl.RelativeTimeFormatUnit][] = [
    [60, "second"],
    [60, "minute"],
    [24, "hour"],
    [7, "day"],
    [4.34524, "week"],
    [12, "month"],
    [Number.POSITIVE_INFINITY, "year"],
  ];

  let value = seconds;
  for (const [amount, unit] of divisions) {
    if (Math.abs(value) < amount) return rtf.format(-Math.round(value), unit);
    value /= amount;
  }
  return rtf.format(-Math.round(value), "year");
}

// ---------------------------------------------------------------------------
// Evidence
// ---------------------------------------------------------------------------

/**
 * A one-line summary of the vector-specific evidence.
 *
 * ⚠️ Every value here is attacker-controlled. Render as text, never as HTML.
 */
export function evidenceSummary(evidence: Evidence | undefined): string | null {
  if (!evidence) return null;
  if (evidence.path) return `${evidence.method ?? "GET"} ${evidence.path}`;
  if (evidence.event_name) {
    return evidence.error_code
      ? `${evidence.event_name} (${evidence.error_code})`
      : evidence.event_name;
  }
  if (evidence.query_name) return `DNS ${evidence.query_name}`;
  if (evidence.mail_from) return `mail from ${evidence.mail_from}`;
  return null;
}
