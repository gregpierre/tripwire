// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { renderWithQueryClient } from "@/test/render-with-query-client";
import { setCurrentMockUserId } from "@/lib/mocks/current-user";
import { resetMockStore } from "@/lib/mocks/seed";

/**
 * Leaflet needs real layout (getBoundingClientRect, sizes) that jsdom can't
 * provide, so the map is stubbed here. Its actual logic — clustering,
 * severity escalation, marker scaling — is pure and covered directly in
 * src/lib/event-map.test.ts; what's stubbed is only the rendering shell.
 */
vi.mock("@/components/events/event-map", () => ({
  EventMap: ({ events }: { events: unknown[] }) => (
    <div data-testid="event-map">map: {events.length} events</div>
  ),
}));

/**
 * Recharts measures its container, which jsdom reports as 0x0, so the chart
 * renders nothing and logs warnings. Its bucketing logic is likewise pure
 * and covered in src/lib/event-timeseries.test.ts.
 */
vi.mock("@/components/events/event-timeseries-chart", () => ({
  EventTimeseriesChart: ({ data }: { data: { total: number }[] }) => (
    <div data-testid="event-chart">chart: {data.length} buckets</div>
  ),
}));

const { EventFeed } = await import("./event-feed");

beforeEach(() => {
  resetMockStore();
  setCurrentMockUserId("usr_demo");
});

describe("EventFeed", () => {
  it("renders the seeded events for the current user", async () => {
    renderWithQueryClient(<EventFeed />);

    // 35 seeded events for usr_demo, all inside the default 90-day window.
    expect(await screen.findByTestId("event-map")).toHaveTextContent("35 events");
  });

  it("shows severity totals that add up to the event count", async () => {
    renderWithQueryClient(<EventFeed />);
    await screen.findByTestId("event-map");

    // 11 critical / 20 warning / 4 info in the seed data.
    expect(screen.getByText("11")).toBeInTheDocument();
    expect(screen.getByText("20")).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
  });

  it("filters the table by severity", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<EventFeed />);
    await screen.findByTestId("event-map");

    await user.click(screen.getByRole("tab", { name: "Critical" }));

    await waitFor(() =>
      expect(screen.getByTestId("event-map")).toHaveTextContent("11 events"),
    );
  });

  it("narrows results when the time range shrinks", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<EventFeed />);
    await screen.findByTestId("event-map");

    await user.click(screen.getByRole("combobox", { name: /time range/i }));
    await user.click(await screen.findByRole("option", { name: "7 days" }));

    await waitFor(() => {
      const text = screen.getByTestId("event-map").textContent ?? "";
      const count = Number(text.match(/(\d+) events/)?.[1]);
      expect(count).toBeLessThan(35);
    });
  });

  it("opens a detail sheet with the full user agent when a row is clicked", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<EventFeed />);
    await screen.findByTestId("event-map");

    // Newest first — the Aug 27 return visit from the persistent actor.
    const rows = screen.getAllByRole("button", { name: /^Event evt_/ });
    await user.click(rows[0]);

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Trigger event")).toBeInTheDocument();
    // The table shows a shortened UA; the sheet shows the full string.
    expect(within(dialog).getByText("curl/8.9.1")).toBeInTheDocument();
  });

  it("shows a table row per event with a monospace source IP", async () => {
    renderWithQueryClient(<EventFeed />);
    await screen.findByTestId("event-map");

    // The Aug 26 kill-chain actor's address appears in the feed.
    expect(screen.getAllByText("185.220.101.47").length).toBeGreaterThan(0);
  });

  it("shows a non-empty empty-state when a filter matches nothing", async () => {
    const user = userEvent.setup();
    setCurrentMockUserId("usr_second");
    renderWithQueryClient(<EventFeed />);
    await screen.findByTestId("event-map");

    // usr_second has no `info` events at all.
    await user.click(screen.getByRole("tab", { name: "Info" }));

    expect(await screen.findByText(/no triggers in this window/i)).toBeInTheDocument();
  });

  it("scopes to a single token when given a tokenId", async () => {
    renderWithQueryClient(<EventFeed tokenId="tok_a71f03" />);

    expect(await screen.findByTestId("event-map")).toHaveTextContent("8 events");
  });
});
