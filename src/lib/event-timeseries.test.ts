import { describe, expect, it } from "vitest";

import { makeEvent } from "@/test/factories";

import { bucketEventsByDay, rangeStartEpoch, severityTotals } from "./event-timeseries";

const NOW = new Date("2026-08-28T12:00:00Z");
/** Unix epoch SECONDS, which is what the backend sends. */
const at = (iso: string) => new Date(iso).getTime() / 1000;

describe("bucketEventsByDay", () => {
  /**
   * Empty days are kept on purpose. Honeytoken traffic is bursty, so the gaps
   * carry as much meaning as the spikes — collapsing them would put a
   * three-day cluster and a three-month lull in adjacent bars.
   */
  it("emits one bucket per day including days with no events", () => {
    const buckets = bucketEventsByDay([makeEvent({ ts: at("2026-08-28T01:00:00Z") })], 7, NOW);

    expect(buckets).toHaveLength(7);
    expect(buckets.filter((b) => b.total === 0)).toHaveLength(6);
  });

  it("orders buckets oldest to newest, ending today", () => {
    const buckets = bucketEventsByDay([], 7, NOW);
    expect(buckets[0].date).toBe("2026-08-22");
    expect(buckets.at(-1)?.date).toBe("2026-08-28");
  });

  it("counts each event into its severity band", () => {
    const buckets = bucketEventsByDay(
      [
        makeEvent({ ts: at("2026-08-28T01:00:00Z"), severity: 95 }), // critical
        makeEvent({ ts: at("2026-08-28T02:00:00Z"), severity: 80 }), // critical (boundary)
        makeEvent({ ts: at("2026-08-28T03:00:00Z"), severity: 70 }), // high
        makeEvent({ ts: at("2026-08-28T04:00:00Z"), severity: 40 }), // medium (boundary)
        makeEvent({ ts: at("2026-08-28T05:00:00Z"), severity: 10 }), // low
      ],
      7,
      NOW,
    );

    expect(buckets.at(-1)).toMatchObject({
      critical: 2,
      high: 1,
      medium: 1,
      low: 1,
      total: 5,
    });
  });

  it("groups by UTC day regardless of time within the day", () => {
    const buckets = bucketEventsByDay(
      [
        makeEvent({ ts: at("2026-08-27T00:00:01Z") }),
        makeEvent({ ts: at("2026-08-27T23:59:59Z") }),
      ],
      7,
      NOW,
    );
    expect(buckets.find((b) => b.date === "2026-08-27")?.total).toBe(2);
  });

  it("drops events older than the window rather than distorting it", () => {
    const buckets = bucketEventsByDay(
      [
        makeEvent({ ts: at("2026-01-01T00:00:00Z") }),
        makeEvent({ ts: at("2026-08-28T00:00:00Z") }),
      ],
      7,
      NOW,
    );
    expect(buckets.reduce((sum, b) => sum + b.total, 0)).toBe(1);
  });

  it("handles a 90-day window", () => {
    const buckets = bucketEventsByDay([], 90, NOW);
    expect(buckets).toHaveLength(90);
    expect(buckets[0].date).toBe("2026-05-31");
  });
});

describe("severityTotals", () => {
  it("returns counts per band, most-urgent first, including zeroes", () => {
    const totals = severityTotals([
      makeEvent({ severity: 90 }),
      makeEvent({ severity: 20 }),
    ]);

    expect(totals).toEqual([
      { band: "critical", count: 1 },
      { band: "high", count: 0 },
      { band: "medium", count: 0 },
      { band: "low", count: 1 },
    ]);
  });
});

describe("rangeStartEpoch", () => {
  /** `since` takes epoch seconds — sending milliseconds would return nothing. */
  it("returns epoch SECONDS for the start of the first day in the window", () => {
    expect(rangeStartEpoch(7, NOW)).toBe(at("2026-08-22T00:00:00Z"));
  });

  it("returns today's start for a one-day window", () => {
    expect(rangeStartEpoch(1, NOW)).toBe(at("2026-08-28T00:00:00Z"));
  });
});
