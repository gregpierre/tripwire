/**
 * TripWire mock API contract.
 *
 * This file is the single source of truth for the shape of data moving between
 * the UI and the (currently mocked) backend. Person A's real AWS backend must
 * satisfy these same shapes — when it exists, only the *internals* of
 * `lib/api/tokens.ts` and `lib/api/events.ts` change (local JSON -> fetch).
 * Nothing in this file, and nothing in any component, should need to change.
 *
 * Prose version with example payloads: docs/architecture/mock-api-contract.md
 */

// ---------------------------------------------------------------------------
// Literal unions
// ---------------------------------------------------------------------------

/** The four honeytoken types TripWire can generate and plant. */
export type TokenType =
  | "aws-access-key"
  | "database-row"
  | "decoy-file"
  | "api-endpoint";

/**
 * `armed`     — planted and watching; the normal healthy state.
 * `triggered` — has been touched at least once; something interacted with it.
 * `disabled`  — deliberately switched off by the user (e.g. during their own
 *               testing, so their own traffic doesn't generate noise).
 */
export type TokenStatus = "armed" | "triggered" | "disabled";

/** Where an alert is delivered when a token fires. */
export type AlertChannel = "email" | "sns" | "slack";

/** How urgently a single trigger event should be treated. */
export type EventSeverity = "info" | "warning" | "critical";

// ---------------------------------------------------------------------------
// Token
// ---------------------------------------------------------------------------

/**
 * Type-specific configuration, discriminated on `type` so TypeScript can narrow
 * `metadata` once you've checked `token.type`.
 */
export type TokenMetadata =
  | AwsKeyMetadata
  | DbRowMetadata
  | DecoyFileMetadata
  | ApiEndpointMetadata;

/**
 * How an AWS key honeytoken is implemented. These detect different things —
 * see docs/token-types/aws-access-key.md.
 *
 * `simulated` — a fabricated, inert string. No AWS resources exist. Detects
 *   file ACCESS only (via the decoy file it's planted in); it cannot detect an
 *   attacker who copies the key and tries it later.
 * `live` — a real IAM user with a deny-all permissions boundary. Detects
 *   actual CREDENTIAL USE, because CloudTrail logs the denied API call.
 */
export type AwsKeyMode = "simulated" | "live";

export interface AwsKeyMetadata {
  type: "aws-access-key";
  mode: AwsKeyMode;
  /**
   * The access key id.
   *
   * In `simulated` mode this is deliberately NOT a valid AWS format: it must
   * look AWS-shaped to a human attacker but must not match `AKIA` + exactly 16
   * uppercase alphanumerics, because a pattern-valid fake key committed to a
   * public repo can trip GitHub secret scanning and AWS's automated
   * leaked-credential quarantine.
   *
   * In `live` mode it is a genuine AWS key and therefore *does* match that
   * pattern — necessarily so. Live keys must never be committed anywhere
   * public, for exactly the reason above.
   */
  accessKeyId: string;
  region: string;
  /** Human note on where this was planted, e.g. "~/.aws/credentials on jump-box-03". */
  placementHint: string;
}

export interface DbRowMetadata {
  type: "database-row";
  tableName: string;
  /** A preview of the fake row as planted, for display on the token detail page. */
  fakeRecordPreview: Record<string, string>;
  placementHint: string;
}

export interface DecoyFileMetadata {
  type: "decoy-file";
  fileName: string;
  fileSizeBytes: number;
  /**
   * Where the decoy file can be re-downloaded from later (e.g. a presigned
   * S3 URL from Person A's real backend).
   *
   * Optional and absent in mock mode: the mock layer runs client-side (it
   * has to, since it's the same code that becomes real `fetch` calls later),
   * so it has no server-side file storage to link to. In mock mode, download
   * only happens once, immediately, from `DeployTokenResponse.snippet` in the
   * wizard's result step — see docs/architecture/mock-api-contract.md.
   */
  downloadUrl?: string;
  placementHint: string;
}

export interface ApiEndpointMetadata {
  type: "api-endpoint";
  /** Realistic-looking but non-functional internal URL an attacker might probe. */
  endpointUrl: string;
  method: "GET" | "POST";
  placementHint: string;
}

export interface Token {
  /** e.g. "tok_9f2ac1" */
  id: string;
  /** User-supplied label, e.g. "Finance S3 decoy key". */
  name: string;
  type: TokenType;
  status: TokenStatus;
  /** ISO 8601. */
  createdAt: string;
  /** ISO 8601, or null if never triggered. */
  lastTriggeredAt: string | null;
  triggerCount: number;
  alertChannels: AlertChannel[];
  metadata: TokenMetadata;
  tags: string[];
}

// ---------------------------------------------------------------------------
// TriggerEvent
// ---------------------------------------------------------------------------

export interface EventGeolocation {
  country: string;
  /** ISO 3166-1 alpha-2, used for flag rendering and map grouping. */
  countryCode: string;
  city: string;
  lat: number;
  lng: number;
}

export interface EventRequestDetails {
  method?: string;
  path?: string;
  headers?: Record<string, string>;
}

export interface TriggerEvent {
  /** e.g. "evt_4a1c88" */
  id: string;
  tokenId: string;
  /** Denormalized from the token so the event feed can render without a join. */
  tokenType: TokenType;
  /** ISO 8601. */
  timestamp: string;
  sourceIp: string;
  geolocation: EventGeolocation;
  userAgent: string;
  /** Populated mainly for `api-endpoint` tokens, where the HTTP request matters. */
  requestDetails?: EventRequestDetails;
  alertsSent: AlertChannel[];
  severity: EventSeverity;
}

// ---------------------------------------------------------------------------
// Endpoints
//
// Note: no request shape carries a userId. Ownership is resolved from the
// caller's auth token server-side, never from a client-supplied id — a client
// that can name the user it wants data for is a client that can read other
// people's data. The mock layer simulates this the same way.
// ---------------------------------------------------------------------------

/** Shared envelope for paginated list responses. */
export interface Paginated {
  total: number;
  page: number;
  pageSize: number;
}

/** GET /tokens */
export interface GetTokensParams {
  status?: TokenStatus;
  type?: TokenType;
  /** Free-text match against the token name. */
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface GetTokensResponse extends Paginated {
  tokens: Token[];
}

/** GET /tokens/:id */
export interface GetTokenResponse {
  token: Token;
}

/** PATCH /tokens/:id — currently only status is mutable. */
export interface UpdateTokenRequest {
  status: TokenStatus;
}

export interface UpdateTokenResponse {
  token: Token;
}

/** POST /tokens/deploy */
export type DeployTokenConfig =
  // `mode` defaults to "simulated" so deploying a token never provisions real
  // AWS resources by accident. "live" requires Person A's backend to create an
  // IAM user, so the wizard keeps it disabled until that exists.
  | { type: "aws-access-key"; region: string; mode: AwsKeyMode }
  | { type: "database-row"; tableName: string; fields: Record<string, string> }
  | {
      type: "decoy-file";
      fileName: string;
      template: "passwords" | "ssh-keys" | "customer-export";
    }
  | { type: "api-endpoint"; path: string; method: "GET" | "POST" };

export interface DeployTokenRequest {
  name: string;
  alertChannels: AlertChannel[];
  tags?: string[];
  // No top-level `type` field: `config` is already discriminated on `type`,
  // and duplicating it here would just be a second place that could disagree
  // with the first.
  config: DeployTokenConfig;
  /**
   * Where the user plans to plant this token, e.g. "~/.aws/credentials on
   * jump-box-03". Copied verbatim into `Token.metadata.placementHint`.
   *
   * This is a top-level request field rather than part of `config` because
   * it means the same thing for every token type — unlike `config`, which is
   * genuinely different per type.
   */
  placementHint: string;
}

export interface DeployTokenResponse {
  token: Token;
  /** Copy-pasteable artifact to plant: an INI block, SQL INSERT, curl example, etc. */
  snippet: string;
  /** Only present for `decoy-file` tokens. */
  downloadUrl?: string;
}

/** GET /events */
export interface GetEventsParams {
  tokenId?: string;
  /** ISO 8601 inclusive lower bound. */
  from?: string;
  /** ISO 8601 inclusive upper bound. */
  to?: string;
  severity?: EventSeverity;
  page?: number;
  pageSize?: number;
}

export interface GetEventsResponse extends Paginated {
  events: TriggerEvent[];
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/**
 * Thrown by the api layer for any non-success outcome, so callers (and
 * TanStack Query) handle mock failures exactly as they'll handle real ones.
 */
export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
