import { SEVERITY_ORDER } from "@/lib/event-display";
import type { EventSeverity, TriggerEvent } from "@/lib/api/types";

export interface MapCluster {
  /** Stable key: distinct locations are keyed by rounded coordinates. */
  key: string;
  lat: number;
  lng: number;
  city: string;
  country: string;
  countryCode: string;
  count: number;
  /** Most severe severity seen at this location — drives the marker colour. */
  topSeverity: EventSeverity;
  sourceIps: string[];
  latestTimestamp: string;
}

/**
 * Groups events by location so the map shows one marker per place rather
 * than 40 overlapping pins.
 *
 * Keyed on coordinates rather than city name: two different cities can share
 * a name, and the coordinates are what actually position the marker.
 */
export function clusterEventsByLocation(events: TriggerEvent[]): MapCluster[] {
  const clusters = new Map<string, MapCluster>();

  for (const event of events) {
    const { lat, lng, city, country, countryCode } = event.geolocation;
    const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;

    const existing = clusters.get(key);
    if (!existing) {
      clusters.set(key, {
        key,
        lat,
        lng,
        city,
        country,
        countryCode,
        count: 1,
        topSeverity: event.severity,
        sourceIps: [event.sourceIp],
        latestTimestamp: event.timestamp,
      });
      continue;
    }

    existing.count += 1;
    if (!existing.sourceIps.includes(event.sourceIp)) {
      existing.sourceIps.push(event.sourceIp);
    }
    if (event.timestamp > existing.latestTimestamp) {
      existing.latestTimestamp = event.timestamp;
    }
    // Escalate, never de-escalate: a location that produced one critical
    // event stays critical on the map even if later events were quieter.
    if (SEVERITY_ORDER.indexOf(event.severity) < SEVERITY_ORDER.indexOf(existing.topSeverity)) {
      existing.topSeverity = event.severity;
    }
  }

  return [...clusters.values()];
}

/**
 * Marker radius in pixels, scaled by event count.
 *
 * Area-proportional (sqrt), not radius-proportional: scaling the radius
 * linearly makes a 4-event location look 4x heavier than a 1-event one when
 * it's actually 16x the area, which overstates it badly.
 */
export function markerRadius(count: number): number {
  const MIN = 5;
  const MAX = 18;
  return Math.min(MAX, MIN + Math.sqrt(count) * 2.5);
}
