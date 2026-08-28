"use client";

import dynamic from "next/dynamic";

import { Skeleton } from "@/components/ui/skeleton";
import { SEVERITY_BANDS, SEVERITY_META } from "@/lib/event-display";
import type { TriggerEvent } from "@/lib/api/types";

/**
 * Leaflet reads `window` at module scope, so the map is loaded client-side
 * only. Without `ssr: false` this crashes the server render outright.
 */
const EventMapInner = dynamic(
  () => import("@/components/events/event-map-inner").then((m) => m.EventMapInner),
  {
    ssr: false,
    loading: () => <Skeleton className="h-[320px] w-full rounded-lg" />,
  },
);

export function EventMap({ events }: { events: TriggerEvent[] }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          {SEVERITY_BANDS.map((severity) => (
            <li key={severity} className="flex items-center gap-1.5 text-xs">
              <span
                aria-hidden
                className="size-2.5 rounded-full"
                style={{
                  background: SEVERITY_META[severity].chartColor,
                  opacity: 0.55,
                  outline: `2px solid ${SEVERITY_META[severity].chartColor}`,
                  outlineOffset: "-2px",
                }}
              />
              <span className="text-muted-foreground">{SEVERITY_META[severity].label}</span>
            </li>
          ))}
        </ul>
        <span className="text-muted-foreground ml-auto text-xs">
          Marker area scales with trigger count
        </span>
      </div>

      <EventMapInner events={events} />

      {/* Stated plainly rather than implied: IP geolocation is a weak signal
          and a VPN or proxy makes it meaningless. */}
      <p className="text-muted-foreground text-xs">
        Locations are approximate IP geolocation — a VPN, proxy, or cloud NAT will place a
        trigger somewhere the attacker isn&apos;t. Treat this as a hint, never attribution.
      </p>
    </div>
  );
}
