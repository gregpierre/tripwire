import { describe, expect, it } from "vitest";

import { getMetadataFields } from "./token-display";
import type { Token } from "@/lib/api/types";

function baseToken(overrides: Partial<Token>): Token {
  return {
    id: "tok_test",
    name: "Test token",
    type: "aws-access-key",
    status: "armed",
    createdAt: "2026-01-01T00:00:00Z",
    lastTriggeredAt: null,
    triggerCount: 0,
    alertChannels: [],
    tags: [],
    metadata: { type: "aws-access-key", accessKeyId: "x", region: "y", placementHint: "z" },
    ...overrides,
  };
}

describe("getMetadataFields", () => {
  it("flattens aws-access-key metadata", () => {
    const token = baseToken({
      metadata: {
        type: "aws-access-key",
        accessKeyId: "AKIA-TEST-0000",
        region: "us-east-1",
        placementHint: "~/.aws/credentials",
      },
    });

    expect(getMetadataFields(token)).toEqual([
      { label: "Access key ID", value: "AKIA-TEST-0000" },
      { label: "Region", value: "us-east-1" },
      { label: "Placement", value: "~/.aws/credentials" },
    ]);
  });

  it("expands each field of a database-row's fakeRecordPreview into its own row", () => {
    const token = baseToken({
      type: "database-row",
      metadata: {
        type: "database-row",
        tableName: "customers",
        fakeRecordPreview: { email: "a@example.com", role: "admin" },
        placementHint: "row 4411",
      },
    });

    expect(getMetadataFields(token)).toEqual([
      { label: "Table", value: "customers" },
      { label: "email", value: "a@example.com" },
      { label: "role", value: "admin" },
      { label: "Placement", value: "row 4411" },
    ]);
  });

  it("formats decoy-file size in bytes and kilobytes", () => {
    const small = baseToken({
      type: "decoy-file",
      metadata: {
        type: "decoy-file",
        fileName: "a.txt",
        fileSizeBytes: 512,
        downloadUrl: "/x",
        placementHint: "share",
      },
    });
    const large = baseToken({
      type: "decoy-file",
      metadata: {
        type: "decoy-file",
        fileName: "b.txt",
        fileSizeBytes: 20461,
        downloadUrl: "/x",
        placementHint: "share",
      },
    });

    expect(getMetadataFields(small)).toContainEqual({ label: "File size", value: "512 B" });
    expect(getMetadataFields(large)).toContainEqual({ label: "File size", value: "20.0 KB" });
  });

  it("flattens api-endpoint metadata", () => {
    const token = baseToken({
      type: "api-endpoint",
      metadata: {
        type: "api-endpoint",
        endpointUrl: "https://internal.example/v1/admin",
        method: "GET",
        placementHint: "stale wiki page",
      },
    });

    expect(getMetadataFields(token)).toEqual([
      { label: "Endpoint", value: "https://internal.example/v1/admin" },
      { label: "Method", value: "GET" },
      { label: "Placement", value: "stale wiki page" },
    ]);
  });
});
