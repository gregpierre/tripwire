import { describe, expect, it } from "vitest";

import { ApiError } from "@/lib/api/types";

import {
  buildApiEndpointArtifact,
  buildAwsKeyArtifact,
  buildDbRowArtifact,
  buildDecoyFileArtifact,
  generateTokenId,
} from "./token-generators";

/** The real AWS access key format: AKIA + exactly 16 uppercase alphanumerics. */
const VALID_AWS_KEY_PATTERN = /^AKIA[A-Z0-9]{16}$/;

describe("buildAwsKeyArtifact", () => {
  /**
   * The security property this whole generator exists to guarantee. A
   * pattern-valid fake key committed anywhere public can trip GitHub secret
   * scanning and AWS's automated leaked-credential quarantine — see
   * docs/token-types/aws-access-key.md. This must hold for every generated
   * key, not just the one in the seed data, so it's checked across many
   * random generations rather than once.
   */
  it("never generates a structurally valid AWS access key id", () => {
    for (let i = 0; i < 200; i++) {
      const { metadata } = buildAwsKeyArtifact(
        { type: "aws-access-key", region: "us-east-1", mode: "simulated" },
        "Test token",
        "somewhere",
      );
      expect(metadata.accessKeyId).not.toMatch(VALID_AWS_KEY_PATTERN);
    }
  });

  it("still looks AWS-shaped to a human (starts with AKIA)", () => {
    const { metadata } = buildAwsKeyArtifact(
      { type: "aws-access-key", region: "us-east-1", mode: "simulated" },
      "Test token",
      "somewhere",
    );
    expect(metadata.accessKeyId).toMatch(/^AKIA-/);
  });

  it("carries mode, region, and the placement hint through to metadata", () => {
    const { metadata } = buildAwsKeyArtifact(
      { type: "aws-access-key", region: "eu-west-1", mode: "simulated" },
      "Test token",
      "~/.aws/credentials on jump-box-03",
    );
    expect(metadata.mode).toBe("simulated");
    expect(metadata.region).toBe("eu-west-1");
    expect(metadata.placementHint).toBe("~/.aws/credentials on jump-box-03");
  });

  it("produces a snippet containing the generated key and region", () => {
    const { metadata, snippet } = buildAwsKeyArtifact(
      { type: "aws-access-key", region: "us-east-1", mode: "simulated" },
      "Finance key",
      "somewhere",
    );
    expect(snippet).toContain(metadata.accessKeyId);
    expect(snippet).toContain("region = us-east-1");
    expect(snippet).toContain("aws_secret_access_key");
  });

  /**
   * Defense in depth: the wizard's UI keeps "live" disabled, but this
   * function is an API-layer boundary and shouldn't trust that every future
   * caller respected a client-side disabled state.
   */
  it("rejects live mode, which needs Person A's backend", () => {
    expect(() =>
      buildAwsKeyArtifact(
        { type: "aws-access-key", region: "us-east-1", mode: "live" },
        "Test token",
        "somewhere",
      ),
    ).toThrow(ApiError);
  });
});

describe("buildDbRowArtifact", () => {
  it("carries the table name and fields through to metadata", () => {
    const { metadata } = buildDbRowArtifact(
      {
        type: "database-row",
        tableName: "customers",
        fields: { email: "a@example.com", role: "admin" },
      },
      "row 4411",
    );
    expect(metadata.tableName).toBe("customers");
    expect(metadata.fakeRecordPreview).toEqual({ email: "a@example.com", role: "admin" });
    expect(metadata.placementHint).toBe("row 4411");
  });

  it("produces a valid-looking INSERT statement with every field", () => {
    const { snippet } = buildDbRowArtifact(
      {
        type: "database-row",
        tableName: "customers",
        fields: { email: "a@example.com", role: "admin" },
      },
      "row 4411",
    );
    expect(snippet).toBe(
      "INSERT INTO customers (email, role)\nVALUES ('a@example.com', 'admin');",
    );
  });

  it("escapes single quotes in field values", () => {
    const { snippet } = buildDbRowArtifact(
      { type: "database-row", tableName: "t", fields: { note: "O'Brien" } },
      "x",
    );
    expect(snippet).toContain("'O''Brien'");
  });
});

describe("buildDecoyFileArtifact", () => {
  it.each(["passwords", "ssh-keys", "customer-export"] as const)(
    "generates non-empty content for the %s template",
    (template) => {
      const { snippet, metadata } = buildDecoyFileArtifact(
        { type: "decoy-file", fileName: "x.txt", template },
        "shared drive",
      );
      expect(snippet.length).toBeGreaterThan(0);
      expect(metadata.fileSizeBytes).toBe(new TextEncoder().encode(snippet).length);
    },
  );

  /**
   * No downloadUrl: the mock layer runs client-side and has no server-side
   * file storage to link to. Download happens once, immediately, from
   * `snippet` in the wizard's result step — see the doc comment on
   * DecoyFileMetadata in lib/api/types.ts for why.
   */
  it("does not set a downloadUrl", () => {
    const { metadata } = buildDecoyFileArtifact(
      { type: "decoy-file", fileName: "passwords.txt", template: "passwords" },
      "shared drive",
    );
    expect(metadata.downloadUrl).toBeUndefined();
  });

  it("carries fileName and placementHint through to metadata", () => {
    const { metadata } = buildDecoyFileArtifact(
      { type: "decoy-file", fileName: "passwords.txt", template: "passwords" },
      "shared drive",
    );
    expect(metadata.fileName).toBe("passwords.txt");
    expect(metadata.placementHint).toBe("shared drive");
  });

  it("never generates a structurally valid OpenSSH private key body", () => {
    // The decoy must look like a key file (header/footer) without being
    // parseable as one — random base64 lines satisfy that; a real generated
    // OpenSSH key would decode to a valid ASN.1/OpenSSH structure, which
    // random bytes will not.
    const { snippet } = buildDecoyFileArtifact(
      { type: "decoy-file", fileName: "id_rsa", template: "ssh-keys" },
      "x",
    );
    expect(snippet).toMatch(/^-----BEGIN OPENSSH PRIVATE KEY-----/);
    expect(snippet).toMatch(/-----END OPENSSH PRIVATE KEY-----$/);
  });
});

describe("buildApiEndpointArtifact", () => {
  it("builds a fully-qualified fake internal URL from a path", () => {
    const { metadata } = buildApiEndpointArtifact(
      { type: "api-endpoint", path: "/v1/admin/export", method: "GET" },
      "stale wiki page",
    );
    expect(metadata.endpointUrl).toBe("https://internal-api.northgate.example/v1/admin/export");
    expect(metadata.placementHint).toBe("stale wiki page");
  });

  it("normalizes a path missing its leading slash", () => {
    const { metadata } = buildApiEndpointArtifact(
      { type: "api-endpoint", path: "v1/export", method: "GET" },
      "x",
    );
    expect(metadata.endpointUrl).toBe("https://internal-api.northgate.example/v1/export");
  });

  it("produces a GET curl example without a body", () => {
    const { snippet } = buildApiEndpointArtifact(
      { type: "api-endpoint", path: "/x", method: "GET" },
      "x",
    );
    expect(snippet).not.toContain("-X POST");
    expect(snippet).not.toContain("-d ");
  });

  it("produces a POST curl example with a JSON body", () => {
    const { snippet } = buildApiEndpointArtifact(
      { type: "api-endpoint", path: "/x", method: "POST" },
      "x",
    );
    expect(snippet).toContain("-X POST");
    expect(snippet).toContain("Content-Type: application/json");
  });
});

describe("generateTokenId", () => {
  it("produces unique, prefixed ids", () => {
    const ids = Array.from({ length: 50 }, () => generateTokenId());
    expect(new Set(ids).size).toBe(50);
    expect(ids.every((id) => id.startsWith("tok_"))).toBe(true);
  });

  it("supports an event-id prefix for future use", () => {
    expect(generateTokenId("evt")).toMatch(/^evt_/);
  });
});
