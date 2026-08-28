import { describe, expect, it } from "vitest";

import { makeToken } from "@/test/factories";
import seedTypes from "@mocks/data/token-types.json";
import type { TokenTypesResponse } from "@/lib/api/types";

import { getArtifactFields, isInertAwsKey, tokenTypeIcon, tokenTypeLabel } from "./token-display";

const catalogue = seedTypes as unknown as TokenTypesResponse;

describe("tokenTypeLabel", () => {
  /** Labels come from the server catalogue, never a hardcoded map. */
  it("uses the catalogue label when available", () => {
    expect(tokenTypeLabel("aws_keys", catalogue)).toBe("AWS access key");
    expect(tokenTypeLabel("decoy_file", catalogue)).toBe("Decoy file");
  });

  /**
   * A type the backend adds before the frontend knows about it should still
   * render something readable rather than blank.
   */
  it("falls back to de-snake-casing an unknown type", () => {
    expect(tokenTypeLabel("brand_new_type")).toBe("Brand new type");
  });
});

describe("tokenTypeIcon", () => {
  it("returns an icon for every type in the catalogue", () => {
    for (const type of Object.keys(catalogue.types)) {
      expect(tokenTypeIcon(type)).toBeTypeOf("object");
    }
  });

  it("falls back rather than crashing on an unknown type", () => {
    expect(tokenTypeIcon("not_a_real_type")).toBeTruthy();
  });
});

describe("getArtifactFields", () => {
  it("flattens artifacts into labelled rows", () => {
    const token = makeToken({
      type: "aws_keys",
      artifacts: {
        deploy_hint: "Commit it to a repo.",
        mode: "simulated",
        aws_access_key_id: "AKIA-ABCD1234-DECOY42",
        region: "us-east-1",
      } as never,
    });

    const fields = getArtifactFields(token);
    expect(fields).toContainEqual(
      expect.objectContaining({ label: "Access key ID", value: "AKIA-ABCD1234-DECOY42" }),
    );
  });

  /** deploy_hint is surfaced prominently on its own, not as a table row. */
  it("excludes deploy_hint from the rows", () => {
    const token = makeToken({ artifacts: { deploy_hint: "Somewhere", filename: "x.txt" } });
    expect(getArtifactFields(token).map((f) => f.label)).not.toContain("deploy_hint");
  });

  it("marks long generated values as block-rendered", () => {
    const token = makeToken({
      artifacts: { content: "line one\nline two", filename: "x.txt" },
    });
    const content = getArtifactFields(token).find((f) => f.label === "Contents");
    expect(content?.block).toBe(true);
  });

  /**
   * The ingest secret is a real HMAC key for the customer's own application,
   * unlike the bait, which is meant to be read.
   */
  it("marks ingest_secret as sensitive", () => {
    const token = makeToken({
      type: "fake_endpoint",
      artifacts: { ingest_secret: "s3cr3t", path: "/v1/x" },
    });
    const secret = getArtifactFields(token).find((f) => f.label === "Ingest secret");
    expect(secret?.sensitive).toBe(true);
  });

  it("skips undefined artifact values", () => {
    const token = makeToken({ artifacts: { filename: "x.txt", content: undefined } });
    expect(getArtifactFields(token).map((f) => f.label)).toEqual(["File name"]);
  });
});

describe("isInertAwsKey", () => {
  /**
   * A simulated key looks real but AWS has never heard of it, so it can never
   * fire. The UI has to say so — a token that silently cannot work is worse
   * than no token.
   */
  it("flags a simulated AWS key", () => {
    expect(
      isInertAwsKey(makeToken({ type: "aws_keys", artifacts: { mode: "simulated" } })),
    ).toBe(true);
  });

  it("does not flag a live AWS key", () => {
    expect(isInertAwsKey(makeToken({ type: "aws_keys", artifacts: { mode: "live" } }))).toBe(false);
  });

  it("does not flag other token types", () => {
    expect(isInertAwsKey(makeToken({ type: "decoy_file" }))).toBe(false);
  });
});
