import type { SeverityBand, TriggerEvent } from "@/lib/api/types";
import { severityBand } from "@/lib/api/types";

export interface TimeseriesBucket {
  /** Bucket start as YYYY-MM-DD (UTC). */
  date: string;
  critical: number;
  high: number;
  medium: number;
  low: number;
  total: number;
}

export const RANGE_OPTIONS = [
  { value: "7d", label: "7 days", days: 7 },
  { value: "30d", label: "30 days", days: 30 },
  { value: "90d", label: "90 days", days: 90 },
] as const;

export type RangeValue = (typeof RANGE_OPTIONS)[number]["value"];

/**
 * Buckets events into one entry per UTC day across the whole range.
 *
 * Empty days are kept deliberately. Honeytoken traffic is bursty, so the gaps
 * carry as much meaning as the spikes — dropping them would put a three-day
 * cluster and a three-month lull in neighbouring bars.
 */
export function bucketEventsByDay(
  events: TriggerEvent[],
  days: number,
  now: Date = new Date(),
): TimeseriesBucket[] {
  const buckets = new Map<string, TimeseriesBucket>();
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  for (let i = days - 1; i >= 0; i--) {
    const day = new Date(end);
    day.setUTCDate(end.getUTCDate() - i);
    const key = day.toISOString().slice(0, 10);
    buckets.set(key, { date: key, critical: 0, high: 0, medium: 0, low: 0, total: 0 });
  }

  for (const event of events) {
    const key = new Date(event.ts * 1000).toISOString().slice(0, 10);
    const bucket = buckets.get(key);
    if (!bucket) continue; // outside the window
    bucket[severityBand(event.severity)] += 1;
    bucket.total += 1;
  }

  return [...buckets.values()];
}

/** Counts per severity band, most-urgent first. */
export function severityTotals(
  events: TriggerEvent[],
): { band: SeverityBand; count: number }[] {
  const bands: SeverityBand[] = ["critical", "high", "medium", "low"];
  return bands.map((band) => ({
    band,
    count: events.filter((e) => severityBand(e.severity) === band).length,
  }));
}

/** Unix epoch SECONDS for the start of the range — what `since` expects. */
export function rangeStartEpoch(days: number, now: Date = new Date()): number {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  start.setUTCDate(start.getUTCDate() - (days - 1));
  return start.getTime() / 1000;
}
