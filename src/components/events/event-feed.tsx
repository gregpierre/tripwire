"use client";

import { useMemo, useState } from "react";
import { MapPinOff, Radar, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState } from "@/components/shared/empty-state";
import {
  ChartSkeleton,
  EventTableSkeleton,
  MapSkeleton,
  StatTilesSkeleton,
} from "@/components/shared/loading-skeletons";
import { EventMap } from "@/components/events/event-map";
import { EventTable } from "@/components/events/event-table";
import { EventDetailSheet } from "@/components/events/event-detail-sheet";
import { EventTimeseriesChart } from "@/components/events/event-timeseries-chart";
import { useEvents } from "@/hooks/use-events";
import { isBenign, SEVERITY_META } from "@/lib/event-display";
import { clusterEventsByLocation } from "@/lib/event-map";
import {
  bucketEventsByDay,
  RANGE_OPTIONS,
  rangeStartEpoch,
  severityTotals,
  type RangeValue,
} from "@/lib/event-timeseries";
import type { TriggerEvent } from "@/lib/api/types";

/** Which slice of the feed the user is looking at. */
type Lens = "all" | "signal" | "noise";

export function EventFeed({ tokenId }: { tokenId?: string } = {}) {
  const [range, setRange] = useState<RangeValue>("90d");
  const [lens, setLens] = useState<Lens>("all");
  const [selected, setSelected] = useState<TriggerEvent | null>(null);

  const days = RANGE_OPTIONS.find((r) => r.value === range)!.days;

  // Always fetch benign events, then filter client-side. The suppressed ones
  // are the evidence that suppression is working — the user has to be able to
  // see them, so they're de-emphasised rather than dropped at the source.
  const { data, isLoading, isError, refetch } = useEvents({
    token_id: tokenId,
    since: rangeStartEpoch(days),
    include_benign: true,
    limit: 500,
  });

  const allEvents = useMemo(() => data?.events ?? [], [data]);

  const events = useMemo(() => {
    if (lens === "signal") return allEvents.filter((e) => !isBenign(e.classification));
    if (lens === "noise") return allEvents.filter((e) => isBenign(e.classification));
    return allEvents;
  }, [allEvents, lens]);

  // The chart always shows the unfiltered set, so switching lens doesn't
  // silently rewrite the shape of the timeline.
  const buckets = useMemo(() => bucketEventsByDay(allEvents, days), [allEvents, days]);
  const totals = useMemo(() => severityTotals(allEvents), [allEvents]);
  const noiseCount = useMemo(
    () => allEvents.filter((e) => isBenign(e.classification)).length,
    [allEvents],
  );
  const { withoutLocation } = useMemo(() => clusterEventsByLocation(events), [events]);

  if (isError) {
    return (
      <EmptyState
        icon={TriangleAlert}
        tone="alert"
        title="Couldn't load events"
        description="The request failed before it reached your event history. Triggers are still being recorded — this is a display problem, not a detection one."
        action={
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            Try again
          </Button>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs value={lens} onValueChange={(v) => setLens(v as Lens)}>
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="signal">Signal</TabsTrigger>
            <TabsTrigger value="noise">
              Noise{noiseCount > 0 ? ` (${noiseCount})` : ""}
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <Select value={range} onValueChange={(v) => v && setRange(v as RangeValue)}>
          <SelectTrigger className="w-[140px]" aria-label="Time range">
            <SelectValue>
              {(v: RangeValue) => RANGE_OPTIONS.find((r) => r.value === v)?.label ?? v}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {RANGE_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {isLoading ? (
        <div className="flex flex-col gap-4">
          <StatTilesSkeleton />
          <ChartSkeleton />
          <MapSkeleton />
          <EventTableSkeleton />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {totals.map(({ band, count }) => (
              <Card key={band} className="relative gap-0 overflow-hidden">
                <span
                  aria-hidden
                  className="absolute inset-y-0 left-0 w-0.5"
                  style={{ background: SEVERITY_META[band].chartColor }}
                />
                <CardContent className="flex flex-col gap-1.5 py-4">
                  <span className="eyebrow">{SEVERITY_META[band].label}</span>
                  <span
                    className="data-value text-2xl leading-none font-semibold"
                    style={count > 0 ? { color: SEVERITY_META[band].chartColor } : undefined}
                  >
                    {count}
                  </span>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="eyebrow">Triggers over time</CardTitle>
            </CardHeader>
            <CardContent>
              <EventTimeseriesChart data={buckets} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="eyebrow">Where triggers came from</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <EventMap events={events} />
              {/* Say how many couldn't be placed, rather than quietly plotting
                  fewer markers than there are events. */}
              {withoutLocation > 0 && (
                <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
                  <MapPinOff className="size-3.5 shrink-0" />
                  {withoutLocation} of {events.length} triggers could not be located — the
                  geolocation provider is off, or the source was a private address.
                </p>
              )}
            </CardContent>
          </Card>

          {events.length === 0 ? (
            <EmptyState
              icon={Radar}
              title="No triggers in this window"
              description={
                lens === "noise"
                  ? "Nothing was classified as crawler, link preview or self-test in this period."
                  : "Nothing has touched your honeytokens in this period."
              }
              footnote={
                lens === "all"
                  ? "That's the good outcome — but honeytokens are high-precision and low-recall. Silence means nobody tripped one, not that nobody is there."
                  : undefined
              }
            />
          ) : (
            <EventTable
              events={events}
              onSelect={setSelected}
              hideTokenColumn={Boolean(tokenId)}
            />
          )}
        </>
      )}

      <EventDetailSheet event={selected} onOpenChange={(open) => !open && setSelected(null)} />
    </div>
  );
}
