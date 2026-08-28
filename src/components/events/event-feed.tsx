"use client";

import { useMemo, useState } from "react";
import { Radar, TriangleAlert } from "lucide-react";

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
import { SEVERITY_META, SEVERITY_ORDER } from "@/lib/event-display";
import {
  bucketEventsByDay,
  RANGE_OPTIONS,
  rangeStartIso,
  severityTotals,
  type RangeValue,
} from "@/lib/event-timeseries";
import type { EventSeverity, TriggerEvent } from "@/lib/api/types";

export function EventFeed({ tokenId }: { tokenId?: string } = {}) {
  const [range, setRange] = useState<RangeValue>("90d");
  const [severity, setSeverity] = useState<EventSeverity | "all">("all");
  const [selected, setSelected] = useState<TriggerEvent | null>(null);

  const days = RANGE_OPTIONS.find((r) => r.value === range)!.days;

  const { data, isLoading, isError, refetch } = useEvents({
    tokenId,
    from: rangeStartIso(days),
    severity: severity === "all" ? undefined : severity,
    pageSize: 500,
  });

  const events = useMemo(() => data?.events ?? [], [data]);
  // The chart always shows every severity so the filter doesn't silently
  // rewrite the shape of the timeline — it filters the table, not the trend.
  const buckets = useMemo(() => bucketEventsByDay(events, days), [events, days]);
  const totals = useMemo(() => severityTotals(events), [events]);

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
        <Tabs
          value={severity}
          onValueChange={(v) => setSeverity(v as EventSeverity | "all")}
        >
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            {SEVERITY_ORDER.map((s) => (
              <TabsTrigger key={s} value={s}>
                {SEVERITY_META[s].label}
              </TabsTrigger>
            ))}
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
          <div className="grid grid-cols-3 gap-3">
            {totals.map(({ severity: s, count }) => (
              <Card key={s} className="relative gap-0 overflow-hidden">
                <span
                  aria-hidden
                  className="absolute inset-y-0 left-0 w-0.5"
                  style={{ background: SEVERITY_META[s].chartColor }}
                />
                <CardContent className="flex flex-col gap-1.5 py-4">
                  <span className="eyebrow">{SEVERITY_META[s].label}</span>
                  <span
                    className="data-value text-2xl leading-none font-semibold"
                    style={count > 0 ? { color: SEVERITY_META[s].chartColor } : undefined}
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
            <CardContent>
              <EventMap events={events} />
            </CardContent>
          </Card>

          {events.length === 0 ? (
            <EmptyState
              icon={Radar}
              title="No triggers in this window"
              description={
                severity === "all"
                  ? "Nothing has touched your honeytokens in this period."
                  : `No ${SEVERITY_META[severity].label.toLowerCase()} events in this period.`
              }
              footnote={
                severity === "all"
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
