import { SEVERITY_ORDER } from "@/lib/event-display";
import type { EventSeverity, TriggerEvent } from "@/lib/api/types";

export interface TimeseriesBucket {
  /** Bucket start, as an ISO date (YYYY-MM-DD). */
  date: string;
  critical: number;
  warning: number;
  info: number;
  total: number;
}

/** Range options offered above the chart. */
export const RANGE_OPTIONS = [
  { value: "7d", label: "7 days", days: 7 },
  { value: "30d", label: "30 days", days: 30 },
  { value: "90d", label: "90 days", days: 90 },
] as const;

export type RangeValue = (typeof RANGE_OPTIONS)[number]["value"];

function toDateKey(iso: string): string {
  return iso.slice(0, 10);
}

/**
 * Buckets events into one entry per day across the whole range.
 *
 * Empty days are included deliberately. Honeytoken traffic is bursty by
 * nature — the *gaps* are as informative as the spikes, and dropping empty
 * days would compress a three-day cluster and a three-month lull into
 * neighbouring bars, which misrepresents the timeline.
 */
export function bucketEventsByDay(
  events: TriggerEvent[],
  days: number,
  now: Date = new Date(),
): TimeseriesBucket[] {
  const buckets = new Map<string, TimeseriesBucket>();

  // Seed every day in the window so gaps render as gaps.
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  for (let i = days - 1; i >= 0; i--) {
    const day = new Date(end);
    day.setUTCDate(end.getUTCDate() - i);
    const key = day.toISOString().slice(0, 10);
    buckets.set(key, { date: key, critical: 0, warning: 0, info: 0, total: 0 });
  }

  for (const event of events) {
    const bucket = buckets.get(toDateKey(event.timestamp));
    if (!bucket) continue; // outside the window
    bucket[event.severity] += 1;
    bucket.total += 1;
  }

  return [...buckets.values()];
}

/** Severity totals across a set of events, in fixed most-urgent-first order. */
export function severityTotals(events: TriggerEvent[]): { severity: EventSeverity; count: number }[] {
  return SEVERITY_ORDER.map((severity) => ({
    severity,
    count: events.filter((e) => e.severity === severity).length,
  }));
}

/** ISO timestamp for the start of the range, for passing to getEvents({ from }). */
export function rangeStartIso(days: number, now: Date = new Date()): string {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  start.setUTCDate(start.getUTCDate() - (days - 1));
  return start.toISOString();
}
