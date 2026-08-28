"use client";

import { CircleMarker, MapContainer, TileLayer, Tooltip } from "react-leaflet";

import "leaflet/dist/leaflet.css";

import { SEVERITY_META } from "@/lib/event-display";
import { formatRelativeTime } from "@/lib/event-display";
import { clusterEventsByLocation, markerRadius } from "@/lib/event-map";
import type { TriggerEvent } from "@/lib/api/types";

/**
 * The actual Leaflet map. Never imported directly — `event-map.tsx` wraps
 * this in a `next/dynamic` with `ssr: false`, because Leaflet touches
 * `window` at module scope and would crash server rendering.
 *
 * Uses `CircleMarker` rather than `Marker`. That's deliberate: Leaflet's
 * default `Marker` icon is loaded from an image path relative to the CSS,
 * which webpack/Turbopack rewrite and break — the classic "markers are
 * invisible" bug that normally needs an icon-path shim. A CircleMarker is
 * pure SVG with no asset to lose, and it lets the marker encode severity by
 * colour and volume by area at the same time.
 */
export function EventMapInner({ events }: { events: TriggerEvent[] }) {
  const clusters = clusterEventsByLocation(events);

  return (
    <MapContainer
      center={[25, 10]}
      zoom={2}
      minZoom={2}
      maxZoom={8}
      scrollWheelZoom={false}
      worldCopyJump
      className="h-[320px] w-full rounded-lg [&_.leaflet-container]:bg-muted"
      style={{ background: "var(--color-muted)" }}
    >
      <TileLayer
        // OpenStreetMap needs no API key. Attribution is a licence
        // requirement, not decoration.
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      />

      {clusters.map((cluster) => {
        const color = SEVERITY_META[cluster.topSeverity].chartColor;
        return (
          <CircleMarker
            key={cluster.key}
            center={[cluster.lat, cluster.lng]}
            radius={markerRadius(cluster.count)}
            pathOptions={{
              color,
              fillColor: color,
              fillOpacity: 0.45,
              weight: 2,
            }}
          >
            <Tooltip direction="top" offset={[0, -4]}>
              <div className="flex flex-col gap-0.5 text-xs">
                <span className="font-medium">
                  {cluster.city}, {cluster.countryCode}
                </span>
                <span>
                  {cluster.count} {cluster.count === 1 ? "trigger" : "triggers"} ·{" "}
                  {SEVERITY_META[cluster.topSeverity].label}
                </span>
                <span className="font-mono text-[11px] opacity-80">
                  {cluster.sourceIps.slice(0, 2).join(", ")}
                  {cluster.sourceIps.length > 2 && ` +${cluster.sourceIps.length - 2}`}
                </span>
                <span className="opacity-70">{formatRelativeTime(cluster.latestTimestamp)}</span>
              </div>
            </Tooltip>
          </CircleMarker>
        );
      })}
    </MapContainer>
  );
}
