# TripWire

A honeytoken-based breach detection dashboard. Generate fake credentials,
database rows, files, and API endpoints; plant them where an attacker would
look; get alerted the moment one is touched.

> **Status:** frontend and backend integrated. The dashboard speaks the real
> API — the same Python/FastAPI service that generates honeytokens and records
> triggers — and has been verified end to end against it with real Cognito
> authentication: sign in, deploy tokens through the wizard, see them on the
> dashboard.
>
> The public demo at [tripwire-ten.vercel.app](https://tripwire-ten.vercel.app)
> runs on seeded data, deliberately: `NEXT_PUBLIC_API_BASE_URL` is unset there,
> which selects the mock layer. That keeps a public URL from depending on a
> backend that may not be running, and it is a one-variable switch, not a
> different build. See [Architecture](#architecture).

---

## Why honeytokens

The median time to detect a breach is measured in months. Most detection
tools work by trying to recognise malicious behaviour among a very large
volume of legitimate behaviour, which means tuning, and tuning means false
positives, and false positives mean alert fatigue.

Honeytokens invert the problem. Instead of asking *"is this activity
malicious?"* — a hard question — they ask *"did anyone touch this thing that
nobody has any reason to touch?"* — an easy one.

A fake AWS key in `~/.aws/credentials` on a jump box has no legitimate user.
A fake admin row in your customers table is referenced by no application
code. A file called `passwords.txt` in an ops share is not something a
colleague needs. So the signal isn't *suspicious*, it's **near-binary**: it
either fired or it didn't, and if it fired, something is wrong.

That is the entire value proposition, and it's worth being precise about its
shape:

**Honeytokens are a high-precision, low-recall control.** When one fires, you
should believe it. When none fire, you have learned almost nothing. They are
a tripwire, not a perimeter — they complement logging and monitoring rather
than replacing either.

---

## Detection engineering: what each token type actually catches

The four token types are not interchangeable. They catch different attacker
behaviours at different stages, with different reliability. Each has a full
writeup in [`docs/token-types/`](docs/token-types/).

| Type | Catches | Attack stage | Signal quality |
|---|---|---|---|
| [AWS access key](docs/token-types/aws-access-key.md) | Credential *use* (live mode) or file access (simulated) | Credential access → lateral movement | Very high in live mode — CloudTrail logs the denied call |
| [Database row](docs/token-types/database-row.md) | Unscoped/bulk queries | Collection → exfiltration | High, but legitimate analysts trip it |
| [Decoy file](docs/token-types/decoy-file.md) | Filesystem rummaging | Discovery | Good; automated scanners are the main noise source |
| [API endpoint](docs/token-types/api-endpoint.md) | Probing, use of leaked docs | Reconnaissance | Cleanest signal, richest metadata |

Two details from those writeups are worth surfacing here, because they're the
kind of thing that only shows up when you actually build this:

**`sts:GetCallerIdentity` cannot be denied by IAM policy.** It succeeds for
any valid credential, no matter how locked down. It's also the first thing an
attacker runs against a key they've found — the AWS equivalent of `whoami`.
So a honeytoken IAM user with a deny-all permissions boundary behaves
*convincingly* during exactly the recon step an attacker performs first,
while remaining incapable of doing anything. That's not a happy accident; it
is why the technique works.

**A permissions boundary beats "attach no policies".** A boundary caps the
maximum permissions the principal can *ever* have, so the honeytoken stays
harmless even if someone later attaches an over-permissive policy by mistake,
or an attacker with IAM write access tries to escalate it. It fails closed.

### Fake security artifacts still interact with real security systems

The generated AWS keys are deliberately **not** valid AWS format — hyphens
break the `AKIA` + 16-alphanumeric pattern:

```
AKIA-TW7X2QMD-DECOY41
```

It reads as an AWS key to a human skimming a credentials file, but it cannot
match the regex GitHub secret scanning uses. Without that, committing a
realistic fake key to a public repo trips GitHub's scanner, which reports it
to AWS, which runs its automated leaked-credential response and quarantines
the associated principal. Nothing real leaked, but you've generated a genuine
security incident.

The general lesson: **anything realistic enough to fool a human is realistic
enough to trip automation.** Design decoys to be convincing to the target and
obviously synthetic to the machinery.

---

## Threat model

### What this defends against

- An attacker with a foothold on a host, enumerating filesystems and
  credential stores
- Lateral movement using credentials found on a compromised machine
- Bulk data collection ahead of exfiltration
- Reconnaissance against internal APIs using leaked or stale documentation
- A malicious insider accessing systems outside their remit
- Ransomware and infostealers, which crawl filesystems indiscriminately

### What it explicitly does not defend against

- **Prevention of anything.** This is purely a detection control. A fired
  honeytoken means you were already breached; the value is finding out in
  minutes rather than months.
- **A careful, targeted attacker.** Someone who queries by specific id, avoids
  bulk operations, and inspects suspicious files offline can do a great deal
  of damage without touching a single token. Honeytokens raise cost and
  reduce dwell time; they do not stop a patient operator.
- **Attacks that never touch the planted assets.** Supply-chain compromise,
  application-layer exploitation, and credential stuffing against your real
  login all bypass this entirely.
- **Attribution.** See below.

### Known limitations, stated plainly

- **IP geolocation is a weak signal.** A VPN, proxy, Tor exit, or cloud NAT
  puts the trigger somewhere the attacker isn't. The map in this app says so
  in the UI. Treat location as a correlation key across events, never as
  attribution.
- **Silence proves nothing.** No alerts might mean nobody's in your
  environment — or that they never found the tokens, or found them and
  recognised them as decoys.
- **You are your own biggest false-positive source.** Testing a token
  triggers it. That's why tokens have a `disabled` status: mute during your
  own testing, re-arm after. Automated scanners, backup jobs, and search
  indexers are the next biggest source, and they're why placement guidance in
  each token-type doc is as specific as it is.
- **A sophisticated attacker may recognise honeytokens.** Deny-all IAM users,
  conveniently-placed credential files, and unreferenced admin endpoints are
  all documented techniques.
- **CloudTrail-based detection has ingestion lag** — minutes, not
  milliseconds. Near-real-time, not real-time.

### Security decisions made in this codebase

These are the ones worth being able to defend:

- **No API request carries a `userId`.** Ownership is resolved server-side
  from the Cognito JWT. A client that can *name* the user whose data it wants
  is one edited request away from reading someone else's honeytoken
  placements — which is a map of where a company's defences are.

  This started as a constraint written into the mock contract before any
  backend existed, and the real backend upholds it: there is no owner
  parameter anywhere in the API surface, and `get_principal` derives
  `owner_id` from the verified token's `sub` claim
  (`backend/backend/api/auth.py`). Getting the `Authorization` header right
  *is* the authorization model. The visible consequence, confirmed in
  testing: signing in with a different account shows an empty dashboard, with
  no way to ask for anyone else's.
- **Cross-user reads return `404`, never `403`.** A `403` confirms the id is
  real and turns the API into an enumeration oracle. Both the backend and the
  mock layer implement this, and the frontend never renders a distinction.
- **Failed logins return one message** for wrong-password and unknown-account
  alike, so the login form can't be used to check whether an email is
  registered. Cognito's "prevent user existence errors" does this server-side;
  the app maps both error types to an identical string so the leak doesn't
  reappear if that setting is ever changed. There's a test asserting the
  message contains no existence hint.
- **The route-protection cookie is not the security boundary.** `proxy.ts`
  reads a marker cookie carrying no token and no PII, purely to avoid a flash
  of protected chrome. It's forgeable, and forging it yields an empty shell —
  verified by actually forging it against a running server and confirming the
  HTML contains no token data.
- **SRP auth, no client secret.** A "secret" shipped in a browser bundle is
  not a secret. SRP proves knowledge of the password without transmitting it.
- **The `?next=` redirect is guarded against open redirect** — absolute URLs,
  protocol-relative `//host`, and backslash tricks are all rejected. Without
  that, a phishing link to *our own* login page could bounce a victim off-site
  immediately after a genuine sign-in, when their guard is lowest.

---

## Architecture

```
Browser
  ├── Next.js App Router (React 19, TypeScript, Tailwind, shadcn/ui)
  ├── AWS Cognito ..................... Signup, email confirmation, login,
  │                                     SRP, silent token refresh.
  └── src/lib/api/ .................... THE SWAP SEAM
        ├── config.ts                   NEXT_PUBLIC_API_BASE_URL decides.
        ├── tokens.ts  ─┬─ real ──────> http-client.ts ──> FastAPI backend
        └── events.ts  ─┴─ unset ─────> lib/mocks/mock-api.ts

backend/  (Person A's service — same code local and on Lambda)
  ├── listener ........ public; records triggers, answers with a decoy
  ├── management ...... JWT-gated; the API the dashboard calls
  └── notifier ........ SQS-driven; email / SNS / Slack alerts
```

Every component reads through `src/lib/api/`. Those files are the only place
that knows whether the data is real, and they dispatch on one environment
variable — so the mock and live paths are the *same components* exercising the
*same shapes*, not two code paths that can drift.

That property is enforced rather than hoped for: `src/lib/api/types.ts` mirrors
the backend's models field-for-field with no rename layer (snake_case
throughout, `lon` not `lng`), and the mock fixtures in `mocks/data/` are
**generated by calling the real backend** — see
`scripts/generate-mock-fixtures.py`. A shape the server would never return
cannot get into the mocks.

The contract is documented in
[`docs/architecture/mock-api-contract.md`](docs/architecture/mock-api-contract.md).
Backend-side docs — threat model, detection engineering, IAM, CloudTrail — are
in [`backend/docs/`](backend/docs/).

---

## Running it

### Frontend against seeded data (no backend needed)

```bash
npm install
cp .env.local.example .env.local   # fill in Cognito values
npm run dev
```

Leave `NEXT_PUBLIC_API_BASE_URL` unset and the app runs on the seeded fixtures.

### Frontend against the real backend

```bash
cd backend
python -m venv .venv && .venv/bin/pip install -e '.[dev]'
cp .env.example .env               # then set TRIPWIRE_COGNITO_* to your pool
.venv/bin/uvicorn backend.main:app --port 8000
```

Then add to `.env.local` and restart `npm run dev`:

```
NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000
```

One caveat worth knowing, because it is not obvious from the error: the
backend's auth is **either/or**, not a fallback chain
(`backend/api/auth.py`). If `TRIPWIRE_COGNITO_USER_POOL_ID` is set it verifies
JWTs and the dev token stops working entirely; if it is unset, only the dev
token is accepted and a Cognito JWT is rejected. A mismatch shows up in the UI
as "Your session has expired" immediately after a successful login.

Note also that ownership comes from the JWT `sub`, so signing in with a real
Cognito account shows an **empty** dashboard rather than the backend's seeded
`dev-owner` data. That is correct behaviour, not a bug.

```bash
npm run check     # typecheck + lint + tests
npm run test      # tests only
npm run build     # production build
```

The suite is hermetic — it never contacts a network service. The exception is
`src/lib/api/live-backend.test.ts`, which is skipped unless
`NEXT_PUBLIC_API_BASE_URL` is set; it exercises the real HTTP client against a
running backend, including a create → update → delete round trip, and is the
only check that can catch the mock layer and the server drifting apart.

```bash
NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000 \
NEXT_PUBLIC_DEV_API_TOKEN=<your TRIPWIRE_DEV_API_TOKEN> \
  npx vitest run src/lib/api/live-backend.test.ts
```

### Reference

| Topic | Where |
|---|---|
| Cognito setup, incl. verifying a pool with only `curl` | [`docs/cognito-setup.md`](docs/cognito-setup.md) |
| Vercel deployment and env vars | [`docs/deployment.md`](docs/deployment.md) |
| AWS budget alerts — **do this before `terraform apply`** | [`docs/aws-cost-protection.md`](docs/aws-cost-protection.md) |
| Plan for catching real scanning traffic | [`docs/real-world-validation.md`](docs/real-world-validation.md) |
| Backend infrastructure | [`backend/infra/terraform/`](backend/infra/terraform/) |

`NEXT_PUBLIC_MOCK_LATENCY` controls simulated API latency in mock mode (`0`
instant, `1` default, `3` slow for inspecting loading states).

---

## Project layout

| Path | What's there |
|---|---|
| `src/lib/api/` | The contract, the HTTP client, and the swap seam |
| `src/lib/auth/` | Cognito wrapper, session refresh, React context |
| `src/lib/mocks/` | Seeded stand-in implementing the same API surface |
| `src/components/` | `dashboard/`, `wizard/`, `events/`, `auth/`, `ui/` |
| `mocks/data/` | Fixtures generated from the real backend, then curated |
| `scripts/` | Fixture generator |
| `docs/` | Token-type writeups, contract, Cognito, deployment, cost, validation |
| `backend/` | Person A's FastAPI service, Terraform, and its own docs |

The demo event data is generated by calling the real backend, then **curated by
hand** — no events invented, no severity or classification edited, only source
IPs and timestamps re-pointed. Random data has faithful shapes but no story:
39 events from 39 distinct IPs, all locatable, nothing ever returning. The
curation adds the two things worth demonstrating:

- **A campaign.** One IP accounts for five triggers across four tokens over six
  days — a scanner sweep finds a canary link, a decoy file is opened, then an
  API key is used. This is what gives the map's escalate-never-de-escalate
  clustering something real to do.
- **Two triggers from inside the network.** A private source IP, which the
  backend returns with an all-null `Geo`. An internal host touching two
  different honeytokens is the most interesting thing this system can catch,
  and it exercises the "couldn't be placed on the map" path.

Both properties are guarded by tests, because regenerating the fixtures would
silently flatten them and the loss is invisible until someone opens the map.
