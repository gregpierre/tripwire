# TripWire API Contract

This is the human-readable version of `src/lib/api/types.ts`, which is the
machine-readable source of truth. If the two ever disagree, the TypeScript wins
and this file is stale — fix it.

## Why this document exists

TripWire is built by two people. Person A owns the AWS backend (Lambda trigger
listeners, token generation, event storage, alerting); Person B owns this
frontend. Person B started first, so the frontend is built against a **local
mock** of the API described here.

The point of pinning the contract down before the backend exists is that the
swap should be mechanical: when the real API ships, only the bodies of
`src/lib/api/tokens.ts` and `src/lib/api/events.ts` change from "read local
JSON" to "call `fetch`". No component, hook, or type changes.

## Authentication and scoping

**No request carries a user id.** Not as a query param, not in a body, not in a
path. The caller's identity is read server-side from the Cognito JWT on the
`Authorization` header.

This is deliberate and worth stating explicitly, because the alternative —
`GET /tokens?userId=...` — is an [IDOR][idor] waiting to happen: any client that
can name the user whose data it wants is one edited request away from reading
someone else's honeytokens. Since honeytoken placement hints describe exactly
where a company's defences are, that leak would be worse than most.

The mock layer simulates the same rule. `src/lib/mocks/current-user.ts` is the
only place a user id enters the system, standing in for "the backend decoded the
JWT". The mock data is stored keyed by user id (see `src/lib/mocks/seed.ts`), so
scoping is structural rather than a filter that could be forgotten.

**Not-found vs. forbidden:** requesting a token that belongs to someone else
returns `404`, not `403`. A `403` would confirm the id is real, which lets an
attacker enumerate valid token ids.

[idor]: https://owasp.org/www-project-web-security-testing-guide/latest/4-Web_Application_Security_Testing/05-Authorization_Testing/04-Testing_for_Insecure_Direct_Object_References

## Core objects

### Token

A honeytoken that has been generated and (presumably) planted somewhere.

```jsonc
{
  "id": "tok_a71f03",
  "name": "Finance S3 decoy key",          // user-supplied label
  "type": "aws-access-key",                 // see token types below
  "status": "triggered",                    // armed | triggered | disabled
  "createdAt": "2026-05-14T16:20:11Z",
  "lastTriggeredAt": "2026-08-26T19:41:33Z", // null if never triggered
  "triggerCount": 3,
  "alertChannels": ["email", "slack"],      // email | sns | slack
  "metadata": { /* type-specific, see below */ },
  "tags": ["prod", "finance", "aws"]
}
```

**Status meanings**

| Status      | Meaning |
|-------------|---------|
| `armed`     | Planted and watching. The normal healthy state. |
| `triggered` | Touched at least once. Something interacted with it. |
| `disabled`  | Deliberately switched off by the user, e.g. while they run their own pen test so their own traffic doesn't create noise. |

`disabled` exists because of a real limitation of this technique: the operator's
own testing generates the same signal an attacker does. Being able to mute a
token is the honest answer to that, and it's the only status the user can set
directly (via `PATCH /tokens/:id`).

### Token metadata

`metadata` is a discriminated union keyed on `type`, so checking `token.type`
narrows it.

| `type` | Fields |
|--------|--------|
| `aws-access-key` | `mode`, `accessKeyId`, `region`, `placementHint` |
| `database-row` | `tableName`, `fakeRecordPreview` (a `Record<string,string>`), `placementHint` |
| `decoy-file` | `fileName`, `fileSizeBytes`, `downloadUrl?`, `placementHint` |
| `api-endpoint` | `endpointUrl`, `method`, `placementHint` |

**`downloadUrl` is optional and absent in mock mode.** The mock api layer runs
client-side by design (it's the same code that becomes real `fetch` calls
later), so it has no server-side file storage to hand back a link to — a
route handler can't see state that only ever existed in a browser tab. This
was tried and it genuinely doesn't work: an earlier version pointed
`downloadUrl` at a Next.js route handler backed by an in-memory store, and it
404'd every time against a real running server, even though the Vitest suite
for it passed (the test called `deployToken()` and the handler in the same
process, which hid the client/server split that a real HTTP round trip
exposes). In mock mode, the decoy file downloads exactly once, immediately,
via a client-side Blob built from `DeployTokenResponse.snippet` in the
wizard's result step. Person A's real backend will populate `downloadUrl`
with a real link (e.g. a presigned S3 URL), at which point the UI can use it
for re-download from the token detail page too.

`placementHint` is a free-text note from the user about where they planted it
("`~/.aws/credentials` on jump-box-03"). It matters more than it looks: when a
token fires months later, that string is the difference between "something
touched token tok_a71f03" and "someone is on jump-box-03".

**`mode` on `aws-access-key`** is `"simulated"` (default) or `"live"`, and it
changes what the token can detect:

- `simulated` — an inert fabricated string. No AWS resources exist. Detects
  file *access* only, via the decoy file it's planted in.
- `live` — a real IAM user with a deny-all permissions boundary. Detects actual
  *credential use*, because CloudTrail logs the denied API call.

> **Security note on `accessKeyId`:** in `simulated` mode the value must look
> AWS-shaped to a human but must **not** match the real AWS key pattern (`AKIA`
> followed by exactly 16 uppercase alphanumerics) — a pattern-valid fake key
> committed to a public repo can trip GitHub secret scanning and AWS's
> automated leaked-credential quarantine. In `live` mode it *is* a real key and
> therefore necessarily matches that pattern, which is why live keys must never
> be committed anywhere public. See `docs/token-types/aws-access-key.md`.

A consequence worth knowing when reading event data: **only `live` keys can
have trigger events of their own**, since a simulated key is inert and nothing
can use it. Enforced by a test in `src/lib/api/events.test.ts`.

### TriggerEvent

One interaction with one token.

```jsonc
{
  "id": "evt_c84b18",
  "tokenId": "tok_84a3de",
  "tokenType": "api-endpoint",              // denormalized so the feed needs no join
  "timestamp": "2026-08-26T19:44:02Z",
  "sourceIp": "185.220.101.47",
  "geolocation": {
    "country": "Germany",
    "countryCode": "DE",                    // ISO 3166-1 alpha-2
    "city": "Frankfurt",
    "lat": 50.1109,
    "lng": 8.6821
  },
  "userAgent": "curl/8.9.1",
  "requestDetails": {                        // optional; mainly for api-endpoint
    "method": "GET",
    "path": "/v1/admin/export",
    "headers": { "accept": "*/*" }
  },
  "alertsSent": ["email", "slack", "sns"],
  "severity": "critical"                     // info | warning | critical
}
```

All timestamps are ISO 8601 in UTC. That is not cosmetic: the frontend
range-filters events by plain string comparison, which is only correct for
zone-normalized ISO strings.

`geolocation` is best-effort IP geolocation and should be presented as such —
it is approximate, and a VPN or proxy makes it meaningless. See the threat model
section of the README.

## Endpoints

All list responses share a pagination envelope: `total`, `page`, `pageSize`.

### `GET /tokens`

Every token belonging to the caller.

Query params (all optional): `status`, `type`, `search` (free-text match on
name), `page` (default 1), `pageSize` (default 20).

```jsonc
{
  "tokens": [ /* Token[] */ ],
  "total": 8,
  "page": 1,
  "pageSize": 20
}
```

Results are sorted newest-created first.

### `GET /tokens/:id`

```jsonc
{ "token": { /* Token */ } }
```

`404` if the token doesn't exist **or** belongs to another user.

### `POST /tokens/deploy`

Generates a new honeytoken and returns it along with the artifact to plant.

Request:

```jsonc
{
  "name": "Finance S3 decoy key",
  "alertChannels": ["email", "slack"],
  "tags": ["prod", "finance"],
  "placementHint": "~/.aws/credentials on jump-box-03, profile [finance-reporting]",
  "config": { "type": "aws-access-key", "region": "us-east-1", "mode": "simulated" }
}
```

Note there's no top-level `type` field — `config` is already discriminated on
`type`, so a second copy of it at the top level would just be a second place
that could disagree with the first. `placementHint` is also top-level rather
than inside `config`, because it means the same thing for every token type,
unlike `config`.

`config` is a discriminated union matching `config.type`:

| `type` | `config` fields |
|--------|-----------------|
| `aws-access-key` | `region`, `mode` (`simulated` \| `live`) |
| `database-row` | `tableName`, `fields` (`Record<string,string>`) |
| `decoy-file` | `fileName`, `template` (`passwords` \| `ssh-keys` \| `customer-export`) |
| `api-endpoint` | `path`, `method` |

Response:

```jsonc
{
  "token": { /* Token, status: "armed" */ },
  "snippet": "[finance-reporting]\naws_access_key_id = AKIA-TW7X2QMD-DECOY41\n...",
  "downloadUrl": undefined  // absent in mock mode — see the DecoyFileMetadata note above
}
```

`snippet` is the copy-pasteable artifact the user plants: an INI block for an
AWS key, a SQL `INSERT` for a database row, a `curl` example for an endpoint —
and for a `decoy-file`, the file's actual content, which the wizard also uses
for its one-time client-side download.

### `PATCH /tokens/:id`

The only mutable field is `status`.

```jsonc
// request
{ "status": "disabled" }

// response
{ "token": { /* updated Token */ } }
```

### `GET /events`

Trigger events for the caller's tokens.

Query params (all optional): `tokenId`, `from` and `to` (inclusive ISO 8601
bounds), `severity`, `page` (default 1), `pageSize` (default 50).

```jsonc
{
  "events": [ /* TriggerEvent[] */ ],
  "total": 8,
  "page": 1,
  "pageSize": 50
}
```

Sorted newest-first.

## Errors

The api layer throws `ApiError` (see `types.ts`) carrying an HTTP-style
`status`, so mock failures are handled by exactly the same code paths that will
handle real ones.

| Status | Meaning |
|--------|---------|
| `404` | Not found, or not owned by the caller (indistinguishable by design) |

## Open questions for Person A

Things to confirm when the backend work starts:

1. **Token id format.** Frontend assumes opaque strings (`tok_` + hex) and never
   parses them. Any format is fine as long as that stays true.
2. **Does `PATCH` support re-arming?** The UI assumes `disabled -> armed` is
   allowed. Also unclear: can a `triggered` token be reset to `armed`, or is
   `triggered` terminal until the token is redeployed?
3. **Event ingestion lag.** How soon after a trigger does it appear in
   `GET /events`? This decides whether the dashboard needs polling, and how
   aggressively.
4. **Severity assignment.** Currently modeled as backend-assigned. Worth
   agreeing on what makes an event `critical` vs. `warning` — that's a detection
   engineering decision, not a UI one.
5. **Geolocation source.** Which IP lookup service, and what happens when it has
   no answer? The frontend currently assumes `geolocation` is always present.
