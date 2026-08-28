# TripWire — detection engine & cloud backend

Honeytokens are fake credentials, files and database rows planted where an
attacker would look. Nothing legitimate ever touches them, so anything that
does is a near-certain sign of compromise. TripWire generates them, catches
the trigger, works out whether it was real, and pages someone.

This is **Person A's half**: the detection engine, the listeners, the alerting
pipeline, the storage layer, and the AWS infrastructure with the IAM design
that goes with it. The dashboard, deploy wizard and auth UI are Person B's,
and talk to the API documented in [docs/API.md](docs/API.md).

```
                                    ┌──────────────────────────────┐
  attacker touches the bait ───────▶│  listener  (public Lambda)   │
  · fetches a canary URL            │  · resolves bait → token     │
  · opens a decoy file              │  · answers with a decoy 404  │
  · uses a planted AWS key          │    identical to a real miss  │
  · resolves a DNS token            │  · classifies + scores       │
  · mails a honey address           └──────────┬───────────────────┘
                                               │ writes event, queues alert
                                    ┌──────────▼───────────┐
                                    │ DynamoDB  │   SQS    │
                                    └──────────┬┴──────────┘
                                               │
                                    ┌──────────▼───────────────────┐
                                    │  notifier  (private Lambda)  │
                                    │  Slack · SES · SNS · webhook │
                                    └──────────────────────────────┘

  dashboard ──JWT──▶ management Lambda ──▶ DynamoDB
```

The listener cannot list tokens, delete anything, or send email. That is the
point of the split — see [docs/IAM.md](docs/IAM.md).

## See it work

No AWS account, no server, no network:

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
python scripts/demo.py
```

It plants three honeytokens, then replays four things happening to them: a
colleague pasting a token URL into Slack, Googlebot indexing it, an attacker
opening a planted `passwords.txt`, and — four minutes later — that attacker
using the AWS key that was inside it. Two of the four are suppressed as noise.
The other two print the alerts that would have gone out, and the run ends with
the reconstructed attack timeline.

## Run it locally

```bash
cp .env.example .env          # the defaults work as-is
uvicorn backend.main:app --reload --port 8000
```

Then:

```bash
curl -X POST localhost:8000/api/tokens \
  -H 'Authorization: Bearer dev-token-change-me' \
  -H 'Content-Type: application/json' \
  -d '{"type":"decoy_file","name":"finance share",
       "placement":"\\\\fs01\\finance","options":{"format":"passwords_txt"}}'
```

Visit the URL that appears inside the generated file, then read
`GET /api/events`. Interactive API docs are at `localhost:8000/docs`.

## What it does

**Nine token types.** Fake AWS keys, API keys, canary URLs, 1x1 web bugs,
honey database rows, honey email addresses, DNS tokens, decoy endpoints in
your own app, and seven decoy file formats — `passwords.txt`, `.env`,
credential CSV, an HTML document with an open-time beacon, an SVG diagram, a
kubeconfig whose API server is the listener, and `.git-credentials`.

**Five trigger vectors.** HTTP, DNS resolution, CloudTrail (a credential
actually being used against AWS), inbound email, and a signed webhook from
your own application. All five go through the same enrichment, scoring and
alerting path.

**Classification, not just detection.** Every trigger is scored 0-100 and
labelled `suspect`, `scanner`, `crawler`, `link_preview` or `self_test`, with
the reasons attached. Slack unfurling a pasted URL is recorded and does not
page anyone; `aws-cli` using a planted key from an unattributed IP scores 100.
Nothing is dropped — the noise is visible, which is what makes the signal
trustworthy.

**Alerting that survives contact with reality.** Slack, SES/SMTP email, SNS
SMS and signed generic webhooks, with per-actor cooldowns, event-level
idempotency, per-channel retry, and one dead channel never blocking the
others.

**Attack timeline reconstruction.** Events clustered by actor into incidents,
each with a plain-English narrative and the tokens touched in order.

## Layout

```
backend/
  config.py            Env config, with boot-time guards that refuse dev shortcuts in prod
  models.py            Domain objects; plain dataclasses, JSON round-trippable
  security.py          HMAC signing/verification for ingest and outbound webhooks
  main.py              App assembly — listener / management / all
  lambda_handler.py    Mangum adapter
  notifier_handler.py  SQS-driven alert delivery
  tokens/
    generators.py      Nine token types. Format fidelity is a security property
    decoys.py          Seven decoy file formats, open-time and use-time beacons
    aws_canary.py      Real, permission-less IAM keys so CloudTrail can see them used
  detect/
    enrich.py          Client IP (XFF read from the right), geolocation, UA parsing
    classify.py        Classification + severity scoring. The noise controls live here
    events.py          The trigger pipeline every vector goes through
    timeline.py        Incident clustering and dashboard aggregates
  alerting/
    render.py          Alert formatting for text, Slack, SMS, webhook
    senders.py         Slack, SES/SMTP, SNS, signed webhook
    dispatcher.py      Fan-out, cooldowns, dedup, retry
    queue.py           Hand-off to SQS so the listener needs no send permissions
  storage/
    sqlite_store.py    Local dev and small self-hosted installs
    dynamo_store.py    Single-table design for the serverless deployment
  api/
    listeners.py       The attacker-facing endpoints
    management.py      The dashboard API
    auth.py            Cognito JWT verification, with a dev-token fallback
infra/
  terraform/           The whole stack: DynamoDB, Lambda, API Gateway, SQS, KMS, IAM
  forwarders/          CloudTrail → ingest forwarder (stdlib only, single file)
scripts/
  demo.py              End-to-end demo, no dependencies on anything external
  build_lambda.sh      Deployment package, built for the Lambda platform not this one
  bootstrap_state.sh   Terraform remote state bucket + lock table
  audit_canary_users.py  Reconcile live IAM canary users against the token store
docs/
  DETECTION_ENGINEERING.md   Why this works, where it doesn't, and the AWS key problem
  THREAT_MODEL.md            Defending the platform itself
  IAM.md                     The three-role split and the iam:CreateUser constraint
  CLOUDTRAIL.md              Making AWS key tokens actually fire
  API.md                     The contract for the dashboard
```

## Tests

```bash
pytest
```

94 tests, no network and no AWS. The ones worth reading first, because they
pin properties rather than behaviour:

* `test_a_real_token_and_an_unknown_url_are_indistinguishable` — compares full
  responses, headers included. If a canary ever answers differently from a
  404, an attacker can map your tokens.
* `test_aws_key_matches_real_format` — a key that doesn't match
  `AKIA[A-Z2-7]{16}` gets filtered out by the attacker's own secret scanner
  before a human sees it.
* `test_xff_is_read_from_the_right_not_the_left` — `X-Forwarded-For` is
  attacker-controlled on the left.
* `test_slack_unfurl_does_not_page_anyone` and
  `test_attributed_bots_do_not_burn_the_token` — the noise controls.
* `test_provisioned_user_is_pathed_boundaried_and_tagged` — without the
  permissions boundary, live mode would mint real IAM credentials.
* `test_detection_failure_still_returns_the_decoy` — a 500 is a tell.

## Deploying

```bash
./scripts/bootstrap_state.sh          # state bucket + lock table, once
./scripts/build_lambda.sh             # build/tripwire.zip
cd infra/terraform
cp terraform.tfvars.example terraform.tfvars
terraform init && terraform apply
```

`terraform apply` twice: the first pass creates the API Gateway, the second
bakes its URL into generated tokens. [docs/CLOUDTRAIL.md](docs/CLOUDTRAIL.md)
covers the honeypot account for live AWS key tokens.

Config is all environment variables — see [.env.example](.env.example). The
ones with sharp edges are documented there and re-checked at boot:
`TRIPWIRE_ENV=prod` refuses to start with a dev API token set, without
Cognito, without a signing key, or on a plaintext listener URL.

## Honest limits

* A honeytoken only fires if an attacker walks into it. Placement is
  everything, and placement is the user's job.
* `TRIPWIRE_AWS_TOKEN_MODE=simulated` generates AWS keys that look real but
  **can never fire**, because AWS never logs an unknown key id. Live mode
  fixes this properly; the distinction is surfaced in the API so the dashboard
  can say so out loud.
* Incident clustering is by source IP. Rotating egress splits one attacker
  into several incidents, and the UI should say so rather than imply certainty.
* On a DNS token the source IP is the resolver, not the attacker. Events are
  marked accordingly instead of putting a misleading pin on a map.
* CloudTrail delivery adds 30–90 seconds before an AWS key token can alert.
  "Instant" is true for HTTP tokens and not for that one.
* The in-process rate limiter is per-Lambda-container. The real limit is the
  API Gateway stage throttle.

More in [docs/THREAT_MODEL.md § Known limitations](docs/THREAT_MODEL.md).
