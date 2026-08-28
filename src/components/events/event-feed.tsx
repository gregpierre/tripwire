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
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState } from "@/components/shared/empty-state";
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
        title="Couldn't load events"
        description="Something went wrong fetching your trigger events."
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
          <Skeleton className="h-[280px] rounded-xl" />
          <Skeleton className="h-[380px] rounded-xl" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3">
            {totals.map(({ severity: s, count }) => (
              <Card key={s}>
                <CardContent className="flex flex-col gap-1 py-4">
                  <span className="flex items-center gap-1.5">
                    <span
                      aria-hidden
                      className="size-2 rounded-[2px]"
                      style={{ background: SEVERITY_META[s].chartColor }}
                    />
                    <span className="text-muted-foreground text-xs">
                      {SEVERITY_META[s].label}
                    </span>
                  </span>
                  <span className="font-mono text-2xl tabular-nums">{count}</span>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Triggers over time</CardTitle>
            </CardHeader>
            <CardContent>
              <EventTimeseriesChart data={buckets} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Where triggers came from</CardTitle>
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
                  ? "Nothing has touched your honeytokens in this period. That's the good outcome — though silence isn't proof nobody's there."
                  : `No ${SEVERITY_META[severity].label.toLowerCase()} events in this period.`
              }
            />
          ) : (
            <EventTable events={events} onSelect={setSelected} />
          )}
        </>
      )}

      <EventDetailSheet event={selected} onOpenChange={(open) => !open && setSelected(null)} />
    </div>
  );
}
