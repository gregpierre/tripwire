import { describe, expect, it } from "vitest";

import { bucketEventsByDay, rangeStartIso, severityTotals } from "./event-timeseries";
import type { TriggerEvent } from "@/lib/api/types";

const NOW = new Date("2026-08-27T12:00:00Z");

function event(timestamp: string, severity: TriggerEvent["severity"]): TriggerEvent {
  return {
    id: `evt_${timestamp}`,
    tokenId: "tok_x",
    tokenType: "api-endpoint",
    timestamp,
    sourceIp: "1.2.3.4",
    geolocation: { country: "X", countryCode: "XX", city: "X", lat: 0, lng: 0 },
    userAgent: "curl/8.9.1",
    alertsSent: ["email"],
    severity,
  };
}

describe("bucketEventsByDay", () => {
  /**
   * Empty days are kept on purpose. Honeytoken traffic is bursty, so the gaps
   * carry as much meaning as the spikes — collapsing them would put a
   * three-day cluster and a three-month lull in adjacent bars.
   */
  it("emits one bucket per day including days with no events", () => {
    const buckets = bucketEventsByDay([event("2026-08-27T01:00:00Z", "critical")], 7, NOW);

    expect(buckets).toHaveLength(7);
    expect(buckets.filter((b) => b.total === 0)).toHaveLength(6);
  });

  it("orders buckets oldest to newest, ending on today", () => {
    const buckets = bucketEventsByDay([], 7, NOW);

    expect(buckets[0].date).toBe("2026-08-21");
    expect(buckets.at(-1)?.date).toBe("2026-08-27");
  });

  it("counts each severity into its own field plus the total", () => {
    const buckets = bucketEventsByDay(
      [
        event("2026-08-27T01:00:00Z", "critical"),
        event("2026-08-27T02:00:00Z", "critical"),
        event("2026-08-27T03:00:00Z", "warning"),
        event("2026-08-27T04:00:00Z", "info"),
      ],
      7,
      NOW,
    );

    const today = buckets.at(-1)!;
    expect(today).toMatchObject({ critical: 2, warning: 1, info: 1, total: 4 });
  });

  it("groups by UTC day regardless of time within the day", () => {
    const buckets = bucketEventsByDay(
      [event("2026-08-26T00:00:01Z", "info"), event("2026-08-26T23:59:59Z", "info")],
      7,
      NOW,
    );

    expect(buckets.find((b) => b.date === "2026-08-26")?.total).toBe(2);
  });

  it("silently drops events older than the window rather than distorting it", () => {
    const buckets = bucketEventsByDay(
      [event("2026-01-01T00:00:00Z", "critical"), event("2026-08-27T00:00:00Z", "critical")],
      7,
      NOW,
    );

    expect(buckets.reduce((sum, b) => sum + b.total, 0)).toBe(1);
  });

  it("handles a 90-day window", () => {
    const buckets = bucketEventsByDay([], 90, NOW);
    expect(buckets).toHaveLength(90);
    expect(buckets[0].date).toBe("2026-05-30");
  });
});

describe("severityTotals", () => {
  it("returns counts in fixed most-urgent-first order, including zeroes", () => {
    const totals = severityTotals([
      event("2026-08-27T01:00:00Z", "critical"),
      event("2026-08-27T02:00:00Z", "info"),
    ]);

    expect(totals).toEqual([
      { severity: "critical", count: 1 },
      { severity: "warning", count: 0 },
      { severity: "info", count: 1 },
    ]);
  });
});

describe("rangeStartIso", () => {
  it("returns the start of the first day in the window", () => {
    expect(rangeStartIso(7, NOW)).toBe("2026-08-21T00:00:00.000Z");
  });

  it("returns today's start for a one-day window", () => {
    expect(rangeStartIso(1, NOW)).toBe("2026-08-27T00:00:00.000Z");
  });
});
