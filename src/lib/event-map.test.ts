import { describe, expect, it } from "vitest";

import { clusterEventsByLocation, markerRadius } from "./event-map";
import type { EventSeverity, TriggerEvent } from "@/lib/api/types";

function event(
  id: string,
  severity: EventSeverity,
  lat: number,
  lng: number,
  sourceIp = "1.2.3.4",
  timestamp = "2026-08-01T00:00:00Z",
): TriggerEvent {
  return {
    id,
    tokenId: "tok_x",
    tokenType: "api-endpoint",
    timestamp,
    sourceIp,
    geolocation: { country: "Testland", countryCode: "TL", city: "Testville", lat, lng },
    userAgent: "curl/8.9.1",
    alertsSent: ["email"],
    severity,
  };
}

describe("clusterEventsByLocation", () => {
  it("groups events at the same coordinates into one marker", () => {
    const clusters = clusterEventsByLocation([
      event("a", "info", 52.3676, 4.9041),
      event("b", "info", 52.3676, 4.9041),
      event("c", "info", 50.1109, 8.6821),
    ]);

    expect(clusters).toHaveLength(2);
    expect(clusters.find((c) => c.lat === 52.3676)?.count).toBe(2);
  });

  /**
   * Escalate, never de-escalate: a location that produced one critical event
   * stays critical on the map even if quieter events followed. Showing it as
   * "info" because the most recent event was benign would hide the worst
   * thing that happened there.
   */
  it("takes the most severe severity seen at a location, regardless of order", () => {
    const criticalFirst = clusterEventsByLocation([
      event("a", "critical", 1, 1),
      event("b", "info", 1, 1),
    ]);
    const criticalLast = clusterEventsByLocation([
      event("a", "info", 1, 1),
      event("b", "critical", 1, 1),
    ]);

    expect(criticalFirst[0].topSeverity).toBe("critical");
    expect(criticalLast[0].topSeverity).toBe("critical");
  });

  it("prefers warning over info but yields to critical", () => {
    const clusters = clusterEventsByLocation([
      event("a", "info", 1, 1),
      event("b", "warning", 1, 1),
    ]);
    expect(clusters[0].topSeverity).toBe("warning");
  });

  it("collects distinct source IPs without duplicates", () => {
    const clusters = clusterEventsByLocation([
      event("a", "info", 1, 1, "1.1.1.1"),
      event("b", "info", 1, 1, "1.1.1.1"),
      event("c", "info", 1, 1, "2.2.2.2"),
    ]);

    expect(clusters[0].sourceIps).toEqual(["1.1.1.1", "2.2.2.2"]);
  });

  it("tracks the latest timestamp at each location", () => {
    const clusters = clusterEventsByLocation([
      event("a", "info", 1, 1, "1.1.1.1", "2026-08-01T00:00:00Z"),
      event("b", "info", 1, 1, "1.1.1.1", "2026-08-20T00:00:00Z"),
      event("c", "info", 1, 1, "1.1.1.1", "2026-08-10T00:00:00Z"),
    ]);

    expect(clusters[0].latestTimestamp).toBe("2026-08-20T00:00:00Z");
  });

  /**
   * Keyed on coordinates, not city name — two different places can share a
   * name, and coordinates are what actually position the marker.
   */
  it("keeps same-named cities at different coordinates separate", () => {
    const a = event("a", "info", 32.7767, -96.797);
    const b = event("b", "info", 51.5074, -0.1278);
    expect(clusterEventsByLocation([a, b])).toHaveLength(2);
  });

  it("returns an empty array for no events", () => {
    expect(clusterEventsByLocation([])).toEqual([]);
  });
});

describe("markerRadius", () => {
  /**
   * Area-proportional (sqrt), not radius-proportional. Scaling the radius
   * linearly would make a 4-event location look 4x heavier than a 1-event
   * one when it's really 16x the area — a classic overstatement.
   */
  it("scales with the square root of count, so area tracks volume", () => {
    // Compare the scaled portion only (radius above the 5px floor). If this
    // were radius-proportional, 4x the events would give 4x this value; it
    // should give 2x, so the marker's *area* is what quadruples.
    const scaled = (count: number) => markerRadius(count) - 5;

    expect(scaled(4) / scaled(1)).toBeCloseTo(2, 5);
    expect(scaled(16) / scaled(1)).toBeCloseTo(4, 5);
  });

  it("grows less per additional event as the count rises", () => {
    const perEvent = (from: number, to: number) =>
      (markerRadius(to) - markerRadius(from)) / (to - from);

    expect(perEvent(1, 4)).toBeGreaterThan(perEvent(4, 16));
  });

  it("stays within sensible pixel bounds even for a big cluster", () => {
    expect(markerRadius(1)).toBeGreaterThanOrEqual(5);
    expect(markerRadius(1000)).toBeLessThanOrEqual(18);
  });
});
