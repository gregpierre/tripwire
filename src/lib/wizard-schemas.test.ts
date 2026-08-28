import { describe, expect, it } from "vitest";

import { parseTags } from "./wizard-schemas";

describe("parseTags", () => {
  it("splits on commas and trims whitespace", () => {
    expect(parseTags("prod, finance ,  aws")).toEqual(["prod", "finance", "aws"]);
  });

  it("drops empty entries from stray or trailing commas", () => {
    expect(parseTags("prod,,finance,")).toEqual(["prod", "finance"]);
    expect(parseTags(",")).toEqual([]);
  });

  it("returns an empty array for blank input", () => {
    expect(parseTags("")).toEqual([]);
    expect(parseTags("   ")).toEqual([]);
  });

  it("returns a single tag unchanged", () => {
    expect(parseTags("prod")).toEqual(["prod"]);
  });
});
