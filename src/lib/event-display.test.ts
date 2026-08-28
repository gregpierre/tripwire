import { describe, expect, it } from "vitest";

import { geo, makeEvent, NO_GEO } from "@/test/factories";

import {
  clientLabel,
  evidenceSummary,
  formatLocation,
  formatRelativeTime,
  hasLocation,
  isAutomatedClient,
  isBenign,
  severityBand,
  severityLabel,
} from "./event-display";

describe("severityBand", () => {
  /** Thresholds match the bands the backend uses in its own alert text. */
  it.each([
    [100, "critical"], [80, "critical"],
    [79, "high"], [60, "high"],
    [59, "medium"], [40, "medium"],
    [39, "low"], [0, "low"],
  ])("maps %i to %s", (score, band) => {
    expect(severityBand(score)).toBe(band);
  });

  it("shows the raw score alongside the band, since reasons argue for the number", () => {
    expect(severityLabel(92)).toBe("Critical · 92");
  });
});

describe("isBenign", () => {
  /**
   * Only suspect and scanner deserve prominence. The rest are noise the
   * system caught on purpose — de-emphasised, never hidden.
   */
  it.each([["crawler"], ["link_preview"], ["self_test"]] as const)(
    "treats %s as benign",
    (c) => expect(isBenign(c)).toBe(true),
  );

  it.each([["suspect"], ["scanner"]] as const)("treats %s as signal", (c) =>
    expect(isBenign(c)).toBe(false),
  );
});

describe("geolocation", () => {
  it("recognises a usable location", () => {
    expect(hasLocation(geo())).toBe(true);
  });

  /** All-null Geo is an object, so a truthiness check alone is not enough. */
  it("rejects an all-null geo object", () => {
    expect(hasLocation(NO_GEO)).toBe(false);
    expect(hasLocation(null)).toBe(false);
  });

  it("rejects a geo with country but no coordinates", () => {
    expect(hasLocation(geo({ lat: null, lon: null }))).toBe(false);
  });

  it("formats what it has, and says so when it has nothing", () => {
    expect(formatLocation(geo())).toBe("Frankfurt, Germany");
    expect(formatLocation(geo({ city: null }))).toBe("Germany");
    expect(formatLocation(NO_GEO)).toBe("Unknown location");
  });
});

describe("client parsing", () => {
  /** Prefer the backend's parse over re-parsing the UA string here. */
  it("uses the backend's parsed client when present", () => {
    const event = makeEvent({
      user_agent: "aws-cli/2.15.30 Python/3.11.6 Linux/6.1",
      evidence: { client: { kind: "tool", client: "aws-cli" } },
    });
    expect(clientLabel(event)).toBe("aws-cli");
    expect(isAutomatedClient(event)).toBe(true);
  });

  it("falls back to a trimmed user agent when the backend didn't parse one", () => {
    const event = makeEvent({ user_agent: "x".repeat(60), evidence: {} });
    expect(clientLabel(event).length).toBeLessThanOrEqual(33);
    expect(isAutomatedClient(event)).toBe(false);
  });

  it("does not flag a browser as automated", () => {
    expect(
      isAutomatedClient(makeEvent({ evidence: { client: { kind: "browser", client: "firefox" } } })),
    ).toBe(false);
  });
});

describe("evidenceSummary", () => {
  it("summarises an http request", () => {
    expect(evidenceSummary({ method: "POST", path: "/v1/admin" })).toBe("POST /v1/admin");
  });

  it("summarises a cloudtrail call with its error code", () => {
    expect(evidenceSummary({ event_name: "GetCallerIdentity", error_code: "AccessDenied" }))
      .toBe("GetCallerIdentity (AccessDenied)");
  });

  it("summarises dns and email vectors", () => {
    expect(evidenceSummary({ query_name: "abc.example.com" })).toBe("DNS abc.example.com");
    expect(evidenceSummary({ mail_from: "a@b.example" })).toBe("mail from a@b.example");
  });

  it("returns null when there is nothing to summarise", () => {
    expect(evidenceSummary({})).toBeNull();
    expect(evidenceSummary(undefined)).toBeNull();
  });
});

describe("formatRelativeTime", () => {
  const now = new Date("2026-08-28T12:00:00Z");
  const at = (iso: string) => new Date(iso).getTime() / 1000;

  it.each([
    ["2026-08-28T11:59:30Z", /second/],
    ["2026-08-28T11:30:00Z", /minute/],
    ["2026-08-28T09:00:00Z", /hour/],
    ["2026-08-26T12:00:00Z", /day/],
    ["2026-08-11T12:00:00Z", /week/],
    ["2026-06-01T12:00:00Z", /month/],
  ])("describes %s with the right unit", (iso, pattern) => {
    expect(formatRelativeTime(at(iso), now)).toMatch(pattern);
  });
});
