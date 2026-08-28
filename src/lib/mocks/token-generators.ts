import type {
  ApiEndpointMetadata,
  AwsKeyMetadata,
  DbRowMetadata,
  DecoyFileMetadata,
  DeployTokenConfig,
} from "@/lib/api/types";
import { ApiError } from "@/lib/api/types";

/**
 * Per-type honeytoken artifact generation.
 *
 * Each `build*` function returns the `metadata` to store on the `Token`, plus
 * a `snippet` — the copy-pasteable thing the user actually plants (an INI
 * block, a SQL `INSERT`, a curl command, or for decoy files, the file
 * contents themselves).
 */

const ALPHANUMERIC = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const BASE64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function randomFrom(alphabet: string, length: number): string {
  let result = "";
  for (let i = 0; i < length; i++) {
    result += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return result;
}

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "") || "token"
  );
}

export function generateTokenId(prefix: "tok" | "evt" = "tok"): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`;
}

// ---------------------------------------------------------------------------
// aws-access-key
// ---------------------------------------------------------------------------

/**
 * Deliberately NOT a valid AWS key format: real access key IDs are `AKIA` +
 * exactly 16 uppercase alphanumerics, with no hyphens. Inserting hyphens
 * keeps it readable as "an AWS key" to a human while guaranteeing it can't
 * match the pattern GitHub secret scanning (and AWS's automated
 * leaked-credential response) look for. See
 * docs/token-types/aws-access-key.md.
 */
function generateSimulatedAccessKeyId(): string {
  const block = randomFrom(ALPHANUMERIC, 8);
  const suffix = String(Math.floor(Math.random() * 100)).padStart(2, "0");
  return `AKIA-${block}-DECOY${suffix}`;
}

export function buildAwsKeyArtifact(
  config: Extract<DeployTokenConfig, { type: "aws-access-key" }>,
  tokenName: string,
  placementHint: string,
): { metadata: AwsKeyMetadata; snippet: string } {
  if (config.mode === "live") {
    // The wizard's UI keeps this option disabled, but the check belongs here
    // too — an API boundary shouldn't trust that every caller respected a
    // client-side disabled state.
    throw new ApiError(
      "Live AWS key provisioning needs Person A's backend (a real IAM user with a deny-all boundary) and isn't available yet.",
      501,
    );
  }

  const accessKeyId = generateSimulatedAccessKeyId();
  // Presentational only — a plausible-looking secret for the snippet. Not
  // part of the stored contract; nothing needs to look it up later.
  const secretAccessKey = randomFrom(BASE64_ALPHABET, 40);
  const profile = slugify(tokenName);

  const metadata: AwsKeyMetadata = {
    type: "aws-access-key",
    mode: "simulated",
    accessKeyId,
    region: config.region,
    placementHint,
  };

  const snippet = [
    `[${profile}]`,
    `aws_access_key_id = ${accessKeyId}`,
    `aws_secret_access_key = ${secretAccessKey}`,
    `region = ${config.region}`,
  ].join("\n");

  return { metadata, snippet };
}

// ---------------------------------------------------------------------------
// database-row
// ---------------------------------------------------------------------------

export function buildDbRowArtifact(
  config: Extract<DeployTokenConfig, { type: "database-row" }>,
  placementHint: string,
): { metadata: DbRowMetadata; snippet: string } {
  const metadata: DbRowMetadata = {
    type: "database-row",
    tableName: config.tableName,
    fakeRecordPreview: config.fields,
    placementHint,
  };

  const columns = Object.keys(config.fields);
  const values = Object.values(config.fields).map(
    (v) => `'${v.replace(/'/g, "''")}'`, // escape for the snippet's own sake, not real SQL execution
  );

  const snippet = `INSERT INTO ${config.tableName} (${columns.join(", ")})\nVALUES (${values.join(", ")});`;

  return { metadata, snippet };
}

// ---------------------------------------------------------------------------
// decoy-file
// ---------------------------------------------------------------------------

function passwordsFileContent(): string {
  return [
    "# IT Security — internal use only. Do not distribute.",
    "",
    `admin:Tr0ub4dor&${Math.floor(Math.random() * 10)}`,
    `backup_svc:B4ckup!${2020 + Math.floor(Math.random() * 6)}`,
    `db_replica:R3pl1ca#${randomFrom(ALPHANUMERIC, 4)}`,
    `vpn_fallback:C0rp@VPN${Math.floor(Math.random() * 100)}`,
  ].join("\n");
}

function sshKeyFileContent(): string {
  const lines = Array.from({ length: 10 }, () => randomFrom(BASE64_ALPHABET, 64));
  return ["-----BEGIN OPENSSH PRIVATE KEY-----", ...lines, "-----END OPENSSH PRIVATE KEY-----"].join(
    "\n",
  );
}

function customerExportFileContent(): string {
  const rows = [
    "id,name,email,plan,mrr",
    "10432,Jordan Alvarez,jordan.alvarez@example-corp.example,enterprise,4200",
    "10433,Priya Natarajan,priya.natarajan@example-corp.example,pro,890",
    "10434,Sam Whitfield,sam.whitfield@example-corp.example,pro,890",
    "10435,Elena Marquez,elena.marquez@example-corp.example,starter,120",
  ];
  return rows.join("\n");
}

const DECOY_TEMPLATES: Record<
  Extract<DeployTokenConfig, { type: "decoy-file" }>["template"],
  () => string
> = {
  passwords: passwordsFileContent,
  "ssh-keys": sshKeyFileContent,
  "customer-export": customerExportFileContent,
};

export function buildDecoyFileArtifact(
  config: Extract<DeployTokenConfig, { type: "decoy-file" }>,
  placementHint: string,
): { metadata: DecoyFileMetadata; snippet: string } {
  const fileContent = DECOY_TEMPLATES[config.template]();
  const fileSizeBytes = new TextEncoder().encode(fileContent).length;

  const metadata: DecoyFileMetadata = {
    type: "decoy-file",
    fileName: config.fileName,
    fileSizeBytes,
    // No downloadUrl: the mock layer has no server-side storage to link to
    // (it runs client-side — see the doc comment on DecoyFileMetadata).
    // Download happens once, immediately, from the wizard's result step,
    // using `snippet` below directly.
    placementHint,
  };

  // The snippet IS the file's content for a decoy file — both the
  // copy-pasteable text and what a client-side Blob download would use.
  return { metadata, snippet: fileContent };
}

// ---------------------------------------------------------------------------
// api-endpoint
// ---------------------------------------------------------------------------

/** Fictional internal domain, matching the seeded api-endpoint tokens. */
const FAKE_INTERNAL_DOMAIN = "https://internal-api.northgate.example";

export function buildApiEndpointArtifact(
  config: Extract<DeployTokenConfig, { type: "api-endpoint" }>,
  placementHint: string,
): { metadata: ApiEndpointMetadata; snippet: string } {
  const path = config.path.startsWith("/") ? config.path : `/${config.path}`;
  const endpointUrl = `${FAKE_INTERNAL_DOMAIN}${path}`;

  const metadata: ApiEndpointMetadata = {
    type: "api-endpoint",
    endpointUrl,
    method: config.method,
    placementHint,
  };

  const snippet =
    config.method === "GET"
      ? `curl -s '${endpointUrl}'`
      : `curl -s -X POST '${endpointUrl}' -H 'Content-Type: application/json' -d '{}'`;

  return { metadata, snippet };
}
