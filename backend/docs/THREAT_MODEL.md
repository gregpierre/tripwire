# Threat model

TripWire is a security tool, which means it is also a target. This document is
about defending the platform, not about the honeytokens it deploys — that is
`DETECTION_ENGINEERING.md`.

## What we are protecting

1. **The token list.** Knowing which URLs, keys and files are bait is enough
   to walk past all of them. This is the crown jewel.
2. **Event history.** The record of a breach. Its integrity matters as much as
   its confidentiality — an attacker who can delete events can erase the
   evidence they were ever there.
3. **Alert delivery.** A platform that can be silenced is worse than none,
   because it produces false confidence.
4. **Alert channel credentials.** A Slack webhook URL is a bearer token for
   posting into someone's incident channel.
5. **Users' AWS accounts.** Live-mode tokens mean the management API can
   create IAM users. That has to be constrained, permanently.

## Who we are defending against

| Actor | Capability | What they want |
|---|---|---|
| An attacker inside a customer's network | Has found some bait; can send arbitrary requests to the listener | To identify which artefacts are canaries before touching one |
| An unauthenticated internet attacker | Can reach the listener and ingest endpoints | To fabricate alerts, enumerate tokens, or take the listener down |
| A malicious or curious customer | A valid Cognito login | To read another customer's tokens or events |
| A compromised listener | Code execution in the internet-facing Lambda | To pivot: read the token table, send mail as us, reach the rest of the account |
| A noisy well-meaning colleague | Pastes a token URL into Slack | Nothing — but they generate the false positives that get the tool muted |

Explicitly **out of scope**: a compromised AWS account root, a malicious
maintainer with commit access, and physical access. Those are real, and not
things this design defends against.

## Threats and what is done about them

### T1 — Canary fingerprinting

*An attacker probes a suspicious URL and identifies it as a honeytoken from
the response.*

This is the threat that shapes the listener. The response to a live token, a
retired token and a URL that was never a token is **byte-identical**: the same
status, body and headers, chosen from the *request's* shape rather than from
whether a token matched. Alerting is queued after the response is written, so
response timing can't be used either. Errors in the detection path are caught
and swallowed — a 500 where a 404 should be is a tell.

`test_a_real_token_and_an_unknown_url_are_indistinguishable` compares full
responses, headers included, and fails the build if this regresses.

*Residual risk:* traffic analysis against the listener's hostname would still
show that it is a shared endpoint. Using a dedicated custom domain per
customer would reduce that; it is not implemented.

### T2 — Token enumeration

*An attacker guesses trigger keys to discover other customers' tokens.*

Trigger keys are 24 characters of lowercase alphanumeric — about 124 bits from
`secrets.choice`. There is no listing endpoint on the listener, and its IAM
role has `GetItem` but deliberately **no** `Query` on the table, so even code
execution in the listener cannot enumerate the token store. API Gateway stage
throttling caps the guess rate long before the entropy would matter.

### T3 — Forged triggers and fabricated breaches

*An attacker POSTs to `/ingest/cloudtrail` to fake a breach and either panic
the customer or bury a real alert in noise.*

Every ingest endpoint requires an HMAC-SHA256 signature over
`timestamp.body`, with a 300-second replay window and constant-time
comparison (`backend/security.py`). Secrets are derived per purpose from one
root key, so a leaked DNS-ingest secret cannot forge CloudTrail events, and
the per-token `fake_endpoint` webhook secret is derived per token id — a
customer's own webhook secret cannot be used against anyone else's token.

The root key lives in an SSM `SecureString` encrypted with a customer-managed
KMS key, read at Lambda cold start. It is not in a Lambda environment
variable, because those are readable by anyone with
`lambda:GetFunctionConfiguration` — a much wider circle than the three roles
allowed to decrypt the parameter.

### T4 — Cross-tenant access

*One customer reads another's tokens or events.*

Every management route derives `owner_id` from the verified Cognito JWT `sub`,
never from a request parameter. Lookups by id check ownership and return
**404, not 403**, on a mismatch — confirming that an id exists is itself a
leak. The DynamoDB store re-filters per-token event queries by owner rather
than trusting that the caller was authorized upstream, so a missed check in a
route can't become a data leak on its own.

Tested in `test_tokens_are_owner_scoped` and
`test_events_for_another_owners_token_are_not_readable`.

### T5 — Compromise of the internet-facing component

*An attacker gets code execution in the listener Lambda.*

The application is deployed as three functions with three roles, and the split
is the control:

| | listener | management | notifier |
|---|---|---|---|
| Reachable from | the internet | a valid JWT | SQS only |
| DynamoDB | `GetItem`, `PutItem` | full CRUD + `Query` | `GetItem`, `Query`, `PutItem` |
| Enumerate tokens | **no** | yes | yes |
| Delete anything | **no** | yes | no |
| Send email / SMS | **no** | yes (test alerts) | yes |
| Other | `sqs:SendMessage` on one queue | `iam:CreateUser` under `/tripwire-canary/` only | — |

So a fully compromised listener can read a token it already has the key for,
write events, and put messages on one queue. It cannot list a customer's
tokens, read a Slack webhook URL, delete evidence, or send mail as us. That
last one is the reason alerts go through a queue at all.

The listener build also serves no OpenAPI schema, which would otherwise
enumerate every listener path for anyone who asked.

### T6 — Privilege escalation through live AWS tokens

*The management API can call `iam:CreateUser`. Unconstrained, that is a
textbook escalation: create a user, attach `AdministratorAccess`, done.*

Three constraints, all in `infra/terraform/iam_canary.tf`:

1. The resource ARN is scoped to `user/tripwire-canary/*`.
2. `iam:CreateUser` is allowed **only** with a condition requiring the
   deny-all permissions boundary, so a created canary can never do anything
   regardless of what is later attached to it.
3. The role has no `iam:AttachUserPolicy`, `iam:PutUserPolicy` or
   `iam:CreatePolicy` at all. It cannot grant anything to anyone.

This is also why live mode belongs in a dedicated account: `docs/CLOUDTRAIL.md`
explains the account separation.

### T7 — Silencing the platform

*An attacker who has tripped a token floods it to bury the alert, or takes the
listener down before touching real bait.*

Cooldowns are keyed on `(token, source IP)`, so flooding from one source
collapses to one alert while a *different* source still pages immediately.
Suppressed events are stored with their suppression reason, so the flood is
visible in the timeline afterwards. API Gateway throttling and reserved
concurrency bound the listener; the in-process limiter is a second line and is
documented as per-container, because on Lambda that is all it can be.

The failure mode we care most about is silent breakage. CloudWatch alarms
watch the alert DLQ, the age of the oldest queued alert, listener errors and
listener throttles, and page a separate ops address — not the customer's
honeytoken channel.

*Residual risk:* a sufficiently large DDoS against the listener still drops
triggers. Real mitigation would be CloudFront with WAF in front; the code
already supports it via `trusted_proxy_hops`, but it is not deployed.

### T8 — Attacker-controlled data reaching us

*Everything the listener records was written by the attacker.*

Only an allow-list of headers is stored, each truncated to 512 bytes, and
`Authorization` values are truncated so a credential is correlatable but not
stored in full. Ingest bodies are capped at 256KB. Evidence is stored as data
and rendered as text — alerts are plain text and Slack `mrkdwn`, never HTML —
and the API sets `Content-Security-Policy: default-src 'none'` plus
`X-Content-Type-Options: nosniff`.

The dashboard is where this matters most, and it is Person B's boundary: **all
event fields are attacker-controlled and must never be rendered as HTML.**

### T9 — Spoofed source IPs

*An attacker prepends `X-Forwarded-For` to poison geolocation and evade
ignore-lists.*

`X-Forwarded-For` is client-appended, so only the rightmost entries — the ones
our own proxies wrote — can be trusted. `client_ip()` indexes from the right
by `trusted_proxy_hops` rather than taking `xff[0]` the way most examples do.
Setting the hop count too high re-introduces the spoof, so the Terraform
variable documents exactly what to set it to.

### T10 — Loss or tampering of evidence

DynamoDB point-in-time recovery is on, deletion protection is on in prod, and
API Gateway access logs give a second, independent record of every listener
hit. CloudTrail in the honeypot account has log file validation enabled. An
attacker who can delete events from the table still has to deal with the
access logs.

## Known limitations

Listed because a threat model that claims completeness is not credible:

* The in-process rate limiter is per-Lambda-container, not global.
* Slack webhook URLs are stored encrypted at rest but are recoverable by the
  management role by necessity — it has to send with them.
* No per-customer data isolation beyond application-level owner scoping. One
  table, one key. Appropriate at this scale; not appropriate at enterprise
  scale.
* No audit log of *management* actions. Who deleted a token, and when, is
  currently only in API Gateway access logs.
* Cognito JWT verification does not check `token_use`-specific audience
  claims beyond `aud`/`client_id`, and does not enforce a max token age
  beyond `exp`.
