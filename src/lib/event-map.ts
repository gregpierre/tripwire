import type { SeverityBand, TriggerEvent } from "@/lib/api/types";
import { hasLocation, severityBand } from "@/lib/event-display";

export interface MapCluster {
  key: string;
  lat: number;
  lon: number;
  city: string | null;
  country: string | null;
  org: string | null;
  count: number;
  /** Worst band seen here — drives the marker colour. */
  topBand: SeverityBand;
  maxSeverity: number;
  sourceIps: string[];
  latestTs: number;
}

const BAND_RANK: Record<SeverityBand, number> = { critical: 0, high: 1, medium: 2, low: 3 };

/**
 * Groups events by location so the map shows one marker per place.
 *
 * Events with no usable geolocation are dropped, not plotted at (0,0) — the
 * backend returns an all-null Geo whenever the provider is off or the source
 * is a private address, and a cluster of markers in the Gulf of Guinea would
 * be a lie. The count of dropped events is returned separately so the UI can
 * say so out loud.
 */
export function clusterEventsByLocation(events: TriggerEvent[]): {
  clusters: MapCluster[];
  withoutLocation: number;
} {
  const clusters = new Map<string, MapCluster>();
  let withoutLocation = 0;

  for (const event of events) {
    if (!hasLocation(event.geo)) {
      withoutLocation += 1;
      continue;
    }

    const { lat, lon, city, country, org } = event.geo;
    const key = `${lat.toFixed(3)},${lon.toFixed(3)}`;
    const band = severityBand(event.severity);
    const existing = clusters.get(key);

    if (!existing) {
      clusters.set(key, {
        key, lat, lon, city, country, org,
        count: 1,
        topBand: band,
        maxSeverity: event.severity,
        sourceIps: [event.source_ip],
        latestTs: event.ts,
      });
      continue;
    }

    existing.count += 1;
    if (!existing.sourceIps.includes(event.source_ip)) existing.sourceIps.push(event.source_ip);
    if (event.ts > existing.latestTs) existing.latestTs = event.ts;
    existing.maxSeverity = Math.max(existing.maxSeverity, event.severity);
    // Escalate, never de-escalate: a place that produced one critical event
    // stays critical even if quieter events followed.
    if (BAND_RANK[band] < BAND_RANK[existing.topBand]) existing.topBand = band;
  }

  return { clusters: [...clusters.values()], withoutLocation };
}

/**
 * Marker radius in pixels.
 *
 * Area-proportional (sqrt), not radius-proportional: scaling the radius
 * linearly makes a 4-event location look 4x heavier than a 1-event one when
 * it is really 16x the area.
 */
export function markerRadius(count: number): number {
  return Math.min(18, 5 + Math.sqrt(count) * 2.5);
}
