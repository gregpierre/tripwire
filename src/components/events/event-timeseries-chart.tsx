"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { SEVERITY_META, SEVERITY_ORDER } from "@/lib/event-display";
import type { TimeseriesBucket } from "@/lib/event-timeseries";
import type { EventSeverity } from "@/lib/api/types";

function formatAxisDate(dateKey: string): string {
  const [, month, day] = dateKey.split("-");
  return `${Number(month)}/${Number(day)}`;
}

interface TooltipPayloadItem {
  dataKey: string;
  value: number;
}

function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: string;
}) {
  if (!active || !payload?.length || !label) return null;

  const total = payload.reduce((sum, item) => sum + (item.value ?? 0), 0);
  if (total === 0) return null;

  const date = new Date(`${label}T00:00:00Z`);
  const heading = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(date);

  return (
    <div className="bg-popover text-popover-foreground rounded-lg border p-2.5 text-xs shadow-md">
      <p className="mb-1.5 font-medium">{heading}</p>
      <ul className="flex flex-col gap-1">
        {SEVERITY_ORDER.map((severity) => {
          const item = payload.find((p) => p.dataKey === severity);
          if (!item?.value) return null;
          return (
            <li key={severity} className="flex items-center gap-2">
              <span
                aria-hidden
                className="size-2 shrink-0 rounded-[2px]"
                style={{ background: SEVERITY_META[severity].chartColor }}
              />
              <span className="text-muted-foreground">{SEVERITY_META[severity].label}</span>
              <span className="ml-auto font-mono tabular-nums">{item.value}</span>
            </li>
          );
        })}
      </ul>
      <p className="text-muted-foreground mt-1.5 border-t pt-1.5">
        {total} {total === 1 ? "event" : "events"} total
      </p>
    </div>
  );
}

export function EventTimeseriesChart({ data }: { data: TimeseriesBucket[] }) {
  const hasEvents = data.some((bucket) => bucket.total > 0);

  return (
    <div className="flex flex-col gap-3">
      {/* Legend is always present for >=2 series, so severity is never
          carried by colour alone. */}
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        {SEVERITY_ORDER.map((severity) => (
          <li key={severity} className="flex items-center gap-1.5 text-xs">
            <span
              aria-hidden
              className="size-2.5 rounded-[2px]"
              style={{ background: SEVERITY_META[severity].chartColor }}
            />
            <span className="text-muted-foreground">{SEVERITY_META[severity].label}</span>
          </li>
        ))}
      </ul>

      <div className="h-[220px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
            <CartesianGrid
              strokeDasharray="3 3"
              vertical={false}
              className="stroke-border"
            />
            <XAxis
              dataKey="date"
              tickFormatter={formatAxisDate}
              tickLine={false}
              axisLine={false}
              minTickGap={24}
              className="text-muted-foreground"
              tick={{ fontSize: 11, fill: "currentColor" }}
            />
            <YAxis
              allowDecimals={false}
              tickLine={false}
              axisLine={false}
              className="text-muted-foreground"
              tick={{ fontSize: 11, fill: "currentColor" }}
            />
            <Tooltip
              content={<ChartTooltip />}
              cursor={{ className: "fill-muted", opacity: 0.5 }}
            />
            {/* Stack order matches SEVERITY_ORDER reversed so `critical` sits
                on top of the stack, where it reads first. */}
            {[...SEVERITY_ORDER].reverse().map((severity: EventSeverity) => (
              <Bar
                key={severity}
                dataKey={severity}
                stackId="severity"
                fill={SEVERITY_META[severity].chartColor}
                // 2px surface gap between stacked segments, per the mark spec.
                stroke="var(--color-card)"
                strokeWidth={1}
                radius={severity === "critical" ? [3, 3, 0, 0] : 0}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>

      {!hasEvents && (
        <p className="text-muted-foreground text-center text-xs">
          No triggers in this window.
        </p>
      )}
    </div>
  );
}
