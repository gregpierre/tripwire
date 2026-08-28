/**
 * TripWire API contract — mirrors the backend in `backend/` exactly.
 *
 * Authoritative source: `backend/docs/API.md`, and the live shapes captured
 * from a running instance. Field names here are the backend's VERBATIM,
 * including `snake_case` and `geo.lon` (not `lng`). That is deliberate: it
 * makes the real HTTP client a pure passthrough with no rename layer, and a
 * rename layer is precisely where field-mapping bugs live. The cost is
 * non-idiomatic TypeScript; the benefit is that what you read here is what
 * the server actually sends.
 *
 * Two clients satisfy this contract — `lib/api/http-client.ts` (real) and
 * `lib/mocks/*` (seeded fixtures). Which one is used is decided in
 * `lib/api/config.ts` by whether NEXT_PUBLIC_API_BASE_URL is set.
 */

// ---------------------------------------------------------------------------
// Enumerations
// ---------------------------------------------------------------------------

/**
 * The nine token types the backend can generate.
 *
 * Do NOT hardcode a display list from this union — the wizard is driven by
 * `GET /api/token-types`, which exists specifically so the wizard and the
 * generator cannot drift apart. This type is for narrowing, not for menus.
 */
export type TokenType =
  | "aws_keys"
  | "api_key"
  | "canary_url"
  | "web_bug"
  | "decoy_file"
  | "db_row"
  | "honey_email"
  | "dns_token"
  | "fake_endpoint";

export type TokenStatus = "armed" | "triggered" | "disabled";

/** How the trigger reached us. */
export type Vector = "http" | "cloudtrail" | "dns" | "email";

/**
 * What the backend decided the trigger actually was.
 *
 * Only `suspect` and `scanner` deserve prominence. The rest are noise the
 * system caught on purpose — and per the API docs they should be
 * de-emphasised, never hidden: being able to see "we suppressed 40 Slack
 * unfurls" is what makes the tool trustworthy.
 */
export type Classification =
  | "suspect"
  | "scanner"
  | "crawler"
  | "link_preview"
  | "self_test";

export type ChannelType = "slack" | "webhook" | "email" | "sms";

// ---------------------------------------------------------------------------
// Core objects
// ---------------------------------------------------------------------------

/**
 * IP geolocation. Every field is independently nullable, and the whole object
 * is all-nulls when TRIPWIRE_GEOIP_PROVIDER=none or the source is a private
 * address. The API docs say plainly: design the map for that case.
 */
export interface Geo {
  country: string | null;
  region: string | null;
  city: string | null;
  lat: number | null;
  lon: number | null;
  asn: string | null;
  org: string | null;
}

/**
 * The generated bait. Shape varies by token type — see the table in
 * `backend/docs/API.md`.
 *
 * Typed as all-optional rather than a discriminated union on purpose: the
 * discriminant lives on `Token.type`, not in here, and the backend is free to
 * add keys. Artifacts are display-only, so a permissive type that forces
 * presence checks at the point of use is safer than a strict one that would
 * need updating every time the backend grows a field.
 */
export interface TokenArtifacts {
  /** One sentence on where to plant it. Present for every type. Show it. */
  deploy_hint?: string;

  // aws_keys
  aws_access_key_id?: string;
  aws_secret_access_key?: string;
  credentials_file?: string;
  /**
   * `"simulated"` means the key looks real but AWS has never heard of it and
   * IT WILL NEVER FIRE. The UI must say so — a token that silently cannot
   * work is worse than no token.
   */
  mode?: "simulated" | "live";

  // api_key
  api_key?: string;
  api_base_url?: string;
  example?: string;

  // canary_url
  url?: string;

  // web_bug
  image_url?: string;
  html_snippet?: string;

  // decoy_file (`content` is stripped from list responses — fetch the detail)
  format?: string;
  filename?: string;
  content?: string;
  preview?: string;
  content_type?: string;
  download_url?: string;

  // db_row
  email?: string;
  password_hash?: string;
  profile_url?: string;
  sql?: string;

  // honey_email
  email_address?: string;

  // dns_token
  hostname?: string;

  // fake_endpoint
  path?: string;
  ingest_url?: string;
  /** A real HMAC key for the customer's own app — worth a copy-once affordance. */
  ingest_secret?: string;
  signature_header?: string;
}

export interface Token {
  token_id: string;
  owner_id: string;
  type: TokenType;
  name: string;
  description: string;
  /** Free text, and the first line of every alert. Required in the wizard. */
  placement: string;
  status: TokenStatus;
  /** The bait identifier baked into generated URLs. */
  trigger_key: string;
  /** Unix epoch SECONDS as a float, UTC. Not milliseconds, not ISO. */
  created_at: number;
  last_triggered_at: number | null;
  trigger_count: number;
  artifacts: TokenArtifacts;
  /** Empty means "all of this owner's channels". */
  channel_ids: string[];
  /** IPs and CIDRs whose triggers are recorded but classified `self_test`. */
  ignore_sources: string[];
}

/**
 * Vector-specific evidence bag.
 *
 * ⚠️ EVERY FIELD HERE IS ATTACKER-CONTROLLED — `user_agent`, `path`,
 * `headers`, `referer`, `mail_from` were all typed by whoever tripped the
 * token. Never render any of it as HTML.
 */
export interface Evidence {
  // http
  method?: string;
  path?: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  http_version?: string;
  referer?: string;
  /** Parsed user agent. */
  client?: {
    kind: "browser" | "tool" | "unknown";
    client: string;
    raw?: string;
  };
  // cloudtrail
  event_name?: string;
  error_code?: string;
  // dns
  query_name?: string;
  // email
  mail_from?: string;
  subject?: string;
}

export interface TriggerEvent {
  event_id: string;
  owner_id: string;
  token_id: string;
  token_type: TokenType;
  vector: Vector;
  /** Unix epoch seconds as a float, UTC. */
  ts: number;
  /** Attacker-controlled. */
  source_ip: string;
  /** Attacker-controlled. Never render as HTML. */
  user_agent: string;
  geo: Geo;
  classification: Classification;
  /** 0-100. Bands: >=80 critical, >=60 high, >=40 medium, else low. */
  severity: number;
  /** Plain-English justification for the score — the argument behind the number. */
  reasons: string[];
  evidence: Evidence;
  alerted: boolean;
  /** Set when no alert was sent, and says why. Show it, or users think alerting is broken. */
  suppression_reason: string | null;
}

export interface AlertChannel {
  channel_id: string;
  type: ChannelType;
  name: string;
  /** Redacted on read — webhook URLs are truncated, phone numbers masked. */
  config: Record<string, string>;
  last_error: string | null;
  last_sent_at: number | null;
}

// ---------------------------------------------------------------------------
// Token-type catalogue (drives the deploy wizard)
// ---------------------------------------------------------------------------

export interface TokenTypeInfo {
  label: string;
  detects: string;
  vector: Vector;
  /**
   * Option name -> description. For `decoy_file`, `options.format` is itself
   * an object of `{format_name: hint}`, hence the union.
   */
  options: Record<string, string | Record<string, string>>;
}

export interface TokenTypesResponse {
  types: Record<string, TokenTypeInfo>;
}

// ---------------------------------------------------------------------------
// Requests and responses
//
// Note the list endpoints return a bare `{tokens}` / `{events}` — there is no
// pagination envelope. They take `limit` (and `since` for events) and return
// newest-first.
// ---------------------------------------------------------------------------

export interface ListTokensParams {
  limit?: number;
}

export interface ListTokensResponse {
  tokens: Token[];
}

export interface CreateTokenRequest {
  type: TokenType;
  name: string;
  placement: string;
  description?: string;
  options?: Record<string, string>;
  channel_ids?: string[];
  ignore_sources?: string[];
}

export interface UpdateTokenRequest {
  name?: string;
  description?: string;
  placement?: string;
  status?: TokenStatus;
  channel_ids?: string[];
  ignore_sources?: string[];
}

export interface ListEventsParams {
  token_id?: string;
  /** Unix epoch seconds. */
  since?: number;
  limit?: number;
  /** Defaults true server-side; false hides crawler/link_preview/self_test. */
  include_benign?: boolean;
}

export interface ListEventsResponse {
  events: TriggerEvent[];
}

export interface StatsParams {
  since?: number;
  limit?: number;
}

export interface MapPoint {
  lat: number;
  lon: number;
  ip: string;
  ts: number;
  severity: number;
  classification: Classification;
}

export interface StatsResponse {
  total_events: number;
  suspect_events: number;
  max_severity: number;
  by_day: Record<string, number>;
  by_country: Record<string, number>;
  by_classification: Record<string, number>;
  by_token_type: Record<string, number>;
  map_points: MapPoint[];
  tokens: { total: number; armed: number; triggered: number; disabled: number };
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/**
 * Thrown for any non-success response, so mock and real failures travel the
 * same path through TanStack Query.
 *
 * A token belonging to another owner returns 404, never 403 — telling the two
 * apart would let someone probe for valid token ids.
 */
export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    /** FastAPI's `detail`, when present. */
    public readonly detail?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Severity bands, matching the thresholds the backend uses in alerts. */
export type SeverityBand = "critical" | "high" | "medium" | "low";

export function severityBand(severity: number): SeverityBand {
  if (severity >= 80) return "critical";
  if (severity >= 60) return "high";
  if (severity >= 40) return "medium";
  return "low";
}
