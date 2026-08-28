import type {
  Classification,
  Geo,
  Token,
  TokenType,
  TriggerEvent,
} from "@/lib/api/types";

/**
 * Builders for backend-shaped test fixtures.
 *
 * Centralised so a contract change breaks one file instead of a dozen, and so
 * every test starts from a shape the real API would actually return.
 */

/** All-null geo — what the backend sends when geolocation is off. */
export const NO_GEO: Geo = {
  country: null,
  region: null,
  city: null,
  lat: null,
  lon: null,
  asn: null,
  org: null,
};

export function geo(overrides: Partial<Geo> = {}): Geo {
  return {
    country: "Germany",
    region: "Hesse",
    city: "Frankfurt",
    lat: 50.1109,
    lon: 8.6821,
    asn: "AS9009",
    org: "M247 Europe SRL",
    ...overrides,
  };
}

export function makeToken(overrides: Partial<Token> = {}): Token {
  return {
    token_id: "tkn_test0000000001",
    owner_id: "usr_demo",
    type: "decoy_file" as TokenType,
    name: "Finance share credentials",
    description: "",
    placement: "\\\\fs01\\finance\\IT\\passwords.txt",
    status: "armed",
    trigger_key: "abcdef0123456789abcdef01",
    created_at: 1_787_000_000,
    last_triggered_at: null,
    trigger_count: 0,
    artifacts: { deploy_hint: "Drop it on a file share.", filename: "passwords.txt" },
    channel_ids: [],
    ignore_sources: [],
    ...overrides,
  };
}

export function makeEvent(overrides: Partial<TriggerEvent> = {}): TriggerEvent {
  return {
    event_id: "evt_test0000000001",
    owner_id: "usr_demo",
    token_id: "tkn_test0000000001",
    token_type: "decoy_file" as TokenType,
    vector: "http",
    ts: 1_787_900_000,
    source_ip: "185.220.101.47",
    user_agent: "curl/8.9.1",
    geo: geo(),
    classification: "suspect" as Classification,
    severity: 70,
    reasons: ["Unattributed request"],
    evidence: { method: "GET", path: "/t/abc/vpn", client: { kind: "tool", client: "curl" } },
    alerted: true,
    suppression_reason: null,
    ...overrides,
  };
}
