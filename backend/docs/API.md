# Management API

The contract the dashboard codes against. Live OpenAPI is at `/docs` on any
non-listener deployment; this document is the annotated version, with the
things the schema can't tell you.

**Auth.** Every `/api/*` route except `/api/token-types` needs
`Authorization: Bearer <jwt>`. In production that is a Cognito access or id
token; locally it is `TRIPWIRE_DEV_API_TOKEN`. The owner is always taken from
the verified token's `sub` — there is no owner parameter anywhere, by design.

**Ownership.** A token or channel belonging to someone else returns **404**,
not 403.

**Timestamps.** Unix epoch seconds as floats, UTC. Formatting is the front
end's call.

---

## Catalogue

### `GET /api/token-types`

Unauthenticated. Drives the deploy wizard: every token type, what it detects,
which vector it uses, and its options. Kept server-side so the wizard and the
generator cannot drift apart.

```json
{"types": {"aws_keys": {"label": "AWS access key",
                        "detects": "Someone using a credential they found…",
                        "vector": "cloudtrail",
                        "options": {"region": "AWS region string…"}}}}
```

For `decoy_file`, `options.format` is an object of `{format_name: hint}` — use
it to populate the format picker and show the hint under each choice.

---

## Tokens

### `POST /api/tokens` → 201

```json
{
  "type": "decoy_file",
  "name": "Finance share credentials",
  "placement": "\\\\fs01\\finance\\IT\\passwords.txt",
  "description": "optional",
  "options": {"format": "passwords_txt"},
  "channel_ids": [],
  "ignore_sources": ["203.0.113.0/24"]
}
```

`placement` is free text and matters more than it looks: it is the first thing
in every alert, and at 3am "where did I put this" is the question that has to
be answered instantly. Make it a required field in the wizard even though the
API allows it to be empty.

`channel_ids` empty means "all of this owner's channels". `ignore_sources`
takes IPs and CIDRs; anything from them is recorded but classified
`self_test` and never pages. Invalid CIDRs are a 422.

The response includes `artifacts` — the generated bait — which is
type-specific:

| Type | Key fields in `artifacts` |
|---|---|
| `aws_keys` | `aws_access_key_id`, `aws_secret_access_key`, `credentials_file`, `mode` |
| `api_key` | `api_key`, `api_base_url`, `example` |
| `canary_url` | `url` |
| `web_bug` | `image_url`, `html_snippet` |
| `decoy_file` | `filename`, `content`, `preview`, `content_type`, `download_url` |
| `db_row` | `email`, `password_hash`, `profile_url`, `sql` |
| `honey_email` | `email_address` |
| `dns_token` | `hostname` |
| `fake_endpoint` | `path`, `ingest_url`, `ingest_secret`, `signature_header` |

Every type also has `deploy_hint`: one sentence on where to plant it. Show it.

> **`mode` on `aws_keys` matters.** `"simulated"` means the key looks real but
> AWS has never heard of it and **it will never fire**. The UI must say so —
> a token that silently cannot work is worse than no token. `"live"` means a
> real, permission-less IAM key that CloudTrail can see being used.

Secret values (`aws_secret_access_key`, `ingest_secret`) are returned on every
read, not just at creation — they are bait, not user secrets. The one thing
worth a copy-once affordance is `ingest_secret`, because it is a real HMAC key
for the customer's own application.

### `GET /api/tokens?limit=100`

Newest first. `artifacts.content` is stripped from the list view — fetch the
detail route for the full decoy body.

### `GET /api/tokens/{id}` · `PATCH /api/tokens/{id}` · `DELETE /api/tokens/{id}`

`PATCH` accepts `name`, `description`, `placement`, `status`
(`armed`/`triggered`/`disabled`), `channel_ids`, `ignore_sources`.

`DELETE` also retires the IAM user behind a live AWS token. It returns 204
even if that cleanup fails — a token the user asked to delete should disappear
from the UI regardless.

### `GET /api/tokens/{id}/download`

The decoy file, with `Content-Disposition: attachment`. Authenticated, so a
plain `<a href>` won't work — fetch with the bearer token and hand the browser
a blob. Byte-identical on every call, so a user always knows which copy they
planted where.

### `POST /api/tokens/{id}/test-alert?channel_id=<optional>`

Sends a clearly-labelled test through the real senders, bypassing every
suppression gate, and stores nothing. Returns `{"sent": [...], "failed":
[{channel_id, error}], "skipped": null}`. Surface `failed[].error` verbatim —
"invalid_payload" from Slack is the difference between a working alert channel
and a silent one.

---

## Events

### `GET /api/events?token_id=&since=&limit=200&include_benign=true`

Newest first. The fields worth building around:

* `classification` — `suspect` · `scanner` · `crawler` · `link_preview` ·
  `self_test`. Only `suspect` and `scanner` are worth prominence; the rest are
  noise the system caught on purpose and should be visually de-emphasised, not
  hidden. Being able to see "we suppressed 40 Slack unfurls" is what makes the
  tool trustworthy.
* `severity` — 0-100. Bands used in alerts: ≥80 CRITICAL, ≥60 HIGH, ≥40
  MEDIUM, below that LOW.
* `reasons` — the plain-English explanation for the score. Show it on the
  event detail; it is the difference between a number and an argument.
* `suppression_reason` — set when no alert was sent, and says why
  (`cooldown…`, `classified link_preview…`). Show it, or users will think
  alerting is broken.
* `evidence` — vector-specific bag: `method`/`path`/`headers` for HTTP,
  `event_name`/`error_code` for CloudTrail, `query_name` for DNS,
  `mail_from`/`subject` for email. `evidence.client` has the parsed user agent
  (`{kind: browser|tool|unknown, client: "aws-cli"}`).
* `geo` — may be entirely null when `TRIPWIRE_GEOIP_PROVIDER=none` or the
  source is a private address. Design the map for that case.

> **Every field here is attacker-controlled.** `user_agent`, `path`,
> `headers`, `referer`, `mail_from` — all of it was typed by whoever tripped
> the token. Never render any of it as HTML.

---

## Incidents and stats

### `GET /api/incidents?since=&include_benign=false`

Events clustered into attack timelines: one actor, gap-cut at 30 minutes.
This is the "what happened" view as opposed to the "what fired" feed.

```json
{"incidents": [{
  "incident_id": "inc_…", "actor_ip": "185.220.101.47",
  "actor_org": "AS9009 M247 Europe SRL", "actor_geo": {...},
  "started_at": 1756…, "ended_at": 1756…, "event_count": 2,
  "max_severity": 100, "classification": "suspect",
  "clients": ["firefox", "aws-cli"],
  "tokens": [{"token_id": "…", "token_type": "decoy_file",
              "first_seen": 1756…, "last_seen": 1756…, "count": 1}],
  "narrative": "185.220.101.47 (Rotterdam), AS9009 M247 Europe SRL triggered 2 tokens (decoy_file then aws_keys) using firefox, aws-cli over 4 minutes — 2 events total."
}]}
```

`narrative` is a ready-made headline; `tokens` is ordered by `first_seen`, so
it maps straight onto a horizontal timeline. Worth saying somewhere in the UI
that clustering is by IP, so an attacker rotating egress shows up as several
incidents — the tool should not imply more certainty than it has.

### `GET /api/stats?since=&limit=2000`

Pre-aggregated for the charts: `by_day`, `by_country`, `by_classification`,
`by_token_type`, `map_points` (`{lat, lon, ip, ts, severity, classification}`),
`total_events`, `suspect_events`, `max_severity`, and `tokens`
(`{total, armed, triggered, disabled}`).

---

## Alert channels

### `POST /api/channels` → 201 · `GET /api/channels` · `DELETE /api/channels/{id}`

```json
{"type": "slack", "name": "#security-alerts",
 "config": {"url": "https://hooks.slack.com/services/…"}}
```

Config by type: `slack`/`webhook` → `{url}` (https only; Slack must be a
`hooks.slack.com` URL), `email` → `{address}`, `sms` → `{phone_number}` in
E.164. Validation failures are 400 with a specific message — show it.

**Responses are redacted.** `config.url` comes back truncated and phone
numbers masked, because a Slack webhook URL is a bearer token for posting into
someone's incident channel. There is no way to read one back, so the UI must
not offer an "edit URL" field that pretends there is — delete and recreate.

`last_error` and `last_sent_at` are on every channel. A channel with a
`last_error` and a stale `last_sent_at` is a silently broken alert path, and
that deserves to be loud in the UI.

---

## Listener endpoints (not for the dashboard)

`/t/*`, `/v1/*` and `/ingest/*` are the attacker-facing and
infrastructure-facing halves. They are excluded from the OpenAPI schema and
the listener deployment serves no schema at all. The dashboard should never
call them — except, deliberately, when a user clicks "test this token", which
should hit the token's own URL from the *browser* so the resulting event shows
the real path an attacker would take. Add the user's own IP to the token's
`ignore_sources` first, or the test will page them.
