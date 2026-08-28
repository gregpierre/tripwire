import type { EventSeverity, TriggerEvent } from "@/lib/api/types";

/**
 * Presentation helpers for trigger events.
 *
 * Colours here are chosen so severity is legible without relying on hue
 * alone (each also differs in weight/label), and they intentionally reuse
 * the same red/amber/slate language as StatusBadge so "triggered" on the
 * dashboard and "critical" in the feed don't fight each other.
 */

export const SEVERITY_META: Record<
  EventSeverity,
  { label: string; badgeClass: string; dotClass: string; chartColor: string }
> = {
  critical: {
    label: "Critical",
    badgeClass:
      "border-destructive/30 bg-destructive/10 text-destructive dark:bg-destructive/20",
    dotClass: "bg-destructive",
    chartColor: "var(--color-severity-critical)",
  },
  warning: {
    label: "Warning",
    badgeClass:
      "border-amber-600/30 bg-amber-500/10 text-amber-700 dark:border-amber-400/30 dark:text-amber-400",
    dotClass: "bg-amber-500",
    chartColor: "var(--color-severity-warning)",
  },
  info: {
    label: "Info",
    badgeClass: "border-border text-muted-foreground",
    dotClass: "bg-muted-foreground",
    chartColor: "var(--color-severity-info)",
  },
};

/** Severity ordered most- to least-urgent, for consistent legend/filter order. */
export const SEVERITY_ORDER: EventSeverity[] = ["critical", "warning", "info"];

/**
 * Condenses a user-agent string to something readable in a table cell.
 *
 * Full UAs are long and mostly boilerplate; what matters at a glance is
 * "was this a browser or a tool?" — a `curl` or `sqlmap` UA against a
 * honeytoken is a far stronger signal than Chrome.
 */
export function shortenUserAgent(userAgent: string): string {
  const patterns: [RegExp, string][] = [
    [/^aws-cli\/([\d.]+)/, "aws-cli $1"],
    [/^Boto3\/([\d.]+)/, "Boto3 $1"],
    [/^python-requests\/([\d.]+)/, "python-requests $1"],
    [/^curl\/([\d.]+)/, "curl $1"],
    [/^libcurl\/([\d.]+)/, "libcurl $1"],
    [/^Go-http-client\/([\d.]+)/, "Go-http-client $1"],
    [/^psql\/([\d.]+)/, "psql $1"],
    [/^sqlmap\/([\d.]+)/, "sqlmap $1"],
    [/^Nmap/, "Nmap NSE"],
    [/Microsoft Office\/[\d.]+ \((\w+)\)/, "MS $1"],
    [/Chrome\/(\d+)/, "Chrome $1"],
    [/Firefox\/(\d+)/, "Firefox $1"],
    [/Version\/([\d.]+).*Safari/, "Safari $1"],
  ];

  for (const [pattern, replacement] of patterns) {
    const match = userAgent.match(pattern);
    if (match) {
      return replacement.replace(/\$1/, match[1] ?? "");
    }
  }
  return userAgent.length > 32 ? `${userAgent.slice(0, 32)}…` : userAgent;
}

/**
 * True for user agents that indicate a tool rather than a person's browser.
 *
 * Worth surfacing: a human opening a decoy file is ambiguous (could be a
 * colleague), but `sqlmap` hitting a honeyrow is not.
 */
export function isAutomatedAgent(userAgent: string): boolean {
  return /^(aws-cli|Boto3|python-requests|curl|libcurl|Go-http-client|psql|sqlmap|Nmap)/.test(
    userAgent,
  );
}

/** "3 hours ago" / "12 days ago", relative to now. */
export function formatRelativeTime(iso: string, now: Date = new Date()): string {
  const seconds = Math.round((now.getTime() - new Date(iso).getTime()) / 1000);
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
    if (Math.abs(value) < amount) {
      return rtf.format(-Math.round(value), unit);
    }
    value /= amount;
  }
  return rtf.format(-Math.round(value), "year");
}

/** Distinct source IPs in a set of events, most-recent-first. */
export function distinctSourceIps(events: TriggerEvent[]): string[] {
  const seen = new Set<string>();
  for (const event of events) {
    seen.add(event.sourceIp);
  }
  return [...seen];
}
