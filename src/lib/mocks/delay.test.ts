import { describe, expect, it } from "vitest";

import { parseLatencyMultiplier, simulateLatency } from "./delay";

describe("parseLatencyMultiplier", () => {
  it("defaults to 1 when unset or empty", () => {
    expect(parseLatencyMultiplier(undefined)).toBe(1);
    expect(parseLatencyMultiplier("")).toBe(1);
  });

  it("parses valid multipliers, including 0 and fractions", () => {
    expect(parseLatencyMultiplier("0")).toBe(0);
    expect(parseLatencyMultiplier("0.25")).toBe(0.25);
    expect(parseLatencyMultiplier("3")).toBe(3);
  });

  // A typo in .env.local should not be able to take the app down, so bad input
  // falls back to the default rather than throwing or producing NaN — a NaN
  // multiplier would make setTimeout fire immediately and silently disable the
  // simulation everywhere.
  it("falls back to 1 for unparseable or negative values", () => {
    expect(parseLatencyMultiplier("fast")).toBe(1);
    expect(parseLatencyMultiplier("-2")).toBe(1);
    expect(parseLatencyMultiplier("NaN")).toBe(1);
  });
});

describe("simulateLatency", () => {
  it("resolves immediately under test", async () => {
    const started = performance.now();
    await simulateLatency();

    expect(performance.now() - started).toBeLessThan(50);
  });
});
