import { describe, expect, it } from "vitest";

import { geo, makeEvent, NO_GEO } from "@/test/factories";

import { clusterEventsByLocation, markerRadius } from "./event-map";

describe("clusterEventsByLocation", () => {
  it("groups events at the same coordinates into one marker", () => {
    const { clusters } = clusterEventsByLocation([
      makeEvent({ event_id: "a", geo: geo({ lat: 52.3676, lon: 4.9041 }) }),
      makeEvent({ event_id: "b", geo: geo({ lat: 52.3676, lon: 4.9041 }) }),
      makeEvent({ event_id: "c", geo: geo({ lat: 50.1109, lon: 8.6821 }) }),
    ]);

    expect(clusters).toHaveLength(2);
    expect(clusters.find((c) => c.lat === 52.3676)?.count).toBe(2);
  });

  /**
   * The backend returns an all-null Geo object (not null) whenever the
   * provider is off or the source is private. Plotting those at 0,0 would put
   * a cluster of fake markers in the Gulf of Guinea, so they're excluded and
   * counted instead — the UI says how many couldn't be placed.
   */
  it("excludes events with no usable location and counts them", () => {
    const { clusters, withoutLocation } = clusterEventsByLocation([
      makeEvent({ event_id: "a", geo: geo() }),
      makeEvent({ event_id: "b", geo: NO_GEO }),
      makeEvent({ event_id: "c", geo: NO_GEO }),
    ]);

    expect(clusters).toHaveLength(1);
    expect(withoutLocation).toBe(2);
  });

  it("treats a partially-null geo without coordinates as unlocatable", () => {
    const { clusters, withoutLocation } = clusterEventsByLocation([
      makeEvent({ geo: geo({ lat: null, lon: null, country: "Germany" }) }),
    ]);

    expect(clusters).toHaveLength(0);
    expect(withoutLocation).toBe(1);
  });

  /**
   * Escalate, never de-escalate: a location that produced one critical event
   * stays critical even if quieter events followed. Showing it as low because
   * the newest event was benign would hide the worst thing that happened.
   */
  it("keeps the worst severity band seen at a location, in either order", () => {
    const worstFirst = clusterEventsByLocation([
      makeEvent({ event_id: "a", severity: 95 }),
      makeEvent({ event_id: "b", severity: 10 }),
    ]);
    const worstLast = clusterEventsByLocation([
      makeEvent({ event_id: "a", severity: 10 }),
      makeEvent({ event_id: "b", severity: 95 }),
    ]);

    expect(worstFirst.clusters[0].topBand).toBe("critical");
    expect(worstLast.clusters[0].topBand).toBe("critical");
    expect(worstLast.clusters[0].maxSeverity).toBe(95);
  });

  it("collects distinct source IPs without duplicates", () => {
    const { clusters } = clusterEventsByLocation([
      makeEvent({ event_id: "a", source_ip: "1.1.1.1" }),
      makeEvent({ event_id: "b", source_ip: "1.1.1.1" }),
      makeEvent({ event_id: "c", source_ip: "2.2.2.2" }),
    ]);

    expect(clusters[0].sourceIps).toEqual(["1.1.1.1", "2.2.2.2"]);
  });

  it("tracks the latest timestamp at each location", () => {
    const { clusters } = clusterEventsByLocation([
      makeEvent({ event_id: "a", ts: 1000 }),
      makeEvent({ event_id: "b", ts: 3000 }),
      makeEvent({ event_id: "c", ts: 2000 }),
    ]);

    expect(clusters[0].latestTs).toBe(3000);
  });

  it("returns nothing for no events", () => {
    expect(clusterEventsByLocation([])).toEqual({ clusters: [], withoutLocation: 0 });
  });
});

describe("markerRadius", () => {
  /**
   * Area-proportional (sqrt), not radius-proportional: scaling the radius
   * linearly would make a 4-event location look 4x heavier than a 1-event one
   * when it is really 16x the area.
   */
  it("scales with the square root of count, so area tracks volume", () => {
    const scaled = (count: number) => markerRadius(count) - 5;
    expect(scaled(4) / scaled(1)).toBeCloseTo(2, 5);
    expect(scaled(16) / scaled(1)).toBeCloseTo(4, 5);
  });

  it("stays within sensible pixel bounds even for a big cluster", () => {
    expect(markerRadius(1)).toBeGreaterThanOrEqual(5);
    expect(markerRadius(1000)).toBeLessThanOrEqual(18);
  });
});
