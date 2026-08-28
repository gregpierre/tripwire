# TripWire

A honeytoken-based breach detection dashboard. Generate fake credentials,
database rows, files, and API endpoints; plant them where an attacker would
look; get alerted the moment one is touched.

> **Status:** frontend complete against a mocked API. Authentication is real
> (AWS Cognito). Token and event data is seeded demo data — the backend that
> would generate and watch real honeytokens is a separate workstream. See
> [Architecture](#architecture) for exactly where that line falls.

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
- **Cross-user reads return `404`, never `403`.** A `403` confirms the id is
  real and turns the API into an enumeration oracle.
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
  ├── AWS Cognito ..................... REAL. Signup, email confirmation,
  │                                     login, SRP, silent token refresh.
  └── src/lib/api/ .................... THE SWAP SEAM
        ├── tokens.ts                   Currently reads seeded JSON.
        └── events.ts                   Becomes fetch() calls unchanged.
```

Everything the UI does goes through `src/lib/api/`. Those two files are the
only place that knows the data is mocked; swapping in a real backend changes
their internals and nothing else. The full contract, including the shapes a
real backend must satisfy and open questions for whoever builds it, is in
[`docs/architecture/mock-api-contract.md`](docs/architecture/mock-api-contract.md).

Mock data is stored **keyed by user id** rather than tagged with an owner
field, so a token can't be reached without first naming a user. Isolation is
structural rather than a `.filter()` someone could delete later.

---

## Running it

```bash
npm install
cp .env.local.example .env.local   # then fill in Cognito values
npm run dev
```

Cognito setup is documented step by step, with the reasoning behind each
setting, in [`docs/cognito-setup.md`](docs/cognito-setup.md) — including how
to verify a pool is configured correctly using only `curl`, before writing
any application code.

```bash
npm run check     # typecheck + lint + tests
npm run test      # tests only
npm run build     # production build
```

Deploying to Vercel — including the environment variables, why no Cognito
callback URLs are needed, and what to verify against the live URL — is in
[`docs/deployment.md`](docs/deployment.md).

`NEXT_PUBLIC_MOCK_LATENCY` controls simulated API latency (`0` instant, `1`
default, `3` slow for inspecting loading states).

A dev-only account switcher in the sidebar changes which seeded dataset is
shown, so per-user isolation is demonstrable live rather than only in tests.

---

## Project layout

| Path | What's there |
|---|---|
| `src/lib/api/` | The contract and the swap seam |
| `src/lib/auth/` | Cognito wrapper, session refresh, React context |
| `src/lib/mocks/` | Seeded data layer and token generators |
| `src/components/` | `dashboard/`, `wizard/`, `events/`, `auth/`, `ui/` |
| `mocks/data/` | Seeded tokens and the demo attack timeline |
| `docs/` | Token-type writeups, API contract, Cognito setup |

The seeded event data is a deliberate narrative, not noise: a scripted
scanner burst, a slow-drip return visitor, opportunistic one-offs, and a
22-minute kill chain on 26 August where a leaked AWS key leads to an admin
endpoint, then a database honeyrow, then a decoy file. It also includes the
operator's own office IP triggering two tokens during testing — because
that's the most common false positive, and it should be visible in the demo
rather than only described in prose.
