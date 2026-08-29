# AWS Cognito Setup

TripWire uses a Cognito User Pool for real authentication. Auth was built
against the real service from the start, before the backend existed, because
it is the one part of the app where a convincing mock teaches you nothing.

This document is the setup runbook **and** the record of *why* each setting is
what it is. The "why" matters more than the clicks: the console UI changes, the
reasoning doesn't.

## What you're creating

| Thing | Purpose |
|---|---|
| **User Pool** | The user directory. Holds accounts, passwords, email verification state. |
| **App Client** | The credential the frontend uses to talk to the pool. Public, no secret. |

You do **not** need an Identity Pool. That's a separate Cognito feature for
handing out temporary AWS credentials so a browser can call AWS services (S3,
DynamoDB) directly. TripWire's frontend never calls AWS services directly — it
only authenticates — so an Identity Pool would be extra attack surface for no
benefit.

---

## Step 1 — Create the User Pool

AWS Console → **Cognito** → **User pools** → **Create user pool**.

Pick a region and remember it (e.g. `us-east-1`). It becomes
`NEXT_PUBLIC_COGNITO_REGION`. Use the same region Person A uses for the
backend, so everything lives together.

### Sign-in options

Set sign-in identifier to **Email**.

Do *not* also tick "User name". Allowing both means an account can be
referenced two ways, which complicates account-recovery and enumeration
behavior for no user-facing benefit here.

### Password policy

Cognito Defaults are acceptable (min 8 chars, requires uppercase, lowercase,
number, symbol). If you want to justify a deviation in an interview, the
defensible modern position is **length over composition** — NIST SP 800-63B
recommends dropping mandatory composition rules and checking against breached
password lists instead. Cognito can't do breach-list checking natively, so
keeping the default composition rules is the pragmatic choice here. Worth
mentioning in the README as a known compromise rather than pretending it's
ideal.

### Multi-factor authentication

Set MFA to **Optional** (or No MFA) for now.

This is a deliberate scope decision, not an oversight, and it's worth being
able to say so out loud: a security tool without MFA is a fair thing for an
interviewer to poke at. The honest answer is that the login flow for MFA needs
extra UI states (`mfaRequired`, `totpRequired` callbacks in the SDK) that
aren't built yet, and shipping a half-working MFA path is worse than a clearly
scoped "not yet". Note it in the README's limitations section.

### Self-service sign-up

**Enable** self-registration — TripWire lets people sign themselves up.

### Email verification

- Attributes to verify: **email**
- Delivery: **Send email with Cognito** (the free tier caps at 50/day, which is
  plenty for development; production would use SES)

Email verification is what makes the `confirm` screen in the app necessary:
after signup, Cognito puts the account in `UNCONFIRMED` and emails a 6-digit
code, which the user enters before they can log in.

### Required attributes

**email** only. Don't require anything else — every extra required attribute is
another field on the signup form and another thing that can fail validation.

---

## Step 2 — Create the App Client

Still in the pool: **App integration** → **App clients** → **Create app client**.

### Critical settings

| Setting | Value | Why |
|---|---|---|
| App type | **Public client** | It runs in a browser. |
| **Client secret** | **Do NOT generate** | ⚠️ The most important setting on this page. |
| Authentication flows | Enable `ALLOW_USER_SRP_AUTH` and `ALLOW_REFRESH_TOKEN_AUTH` | |
| Authentication flows | Do **not** enable `ALLOW_USER_PASSWORD_AUTH` | |

**Why no client secret:** anything shipped to a browser is readable by the
user. A "secret" in frontend JavaScript is not a secret — it's a value in
plain sight that merely *looks* protected. Cognito's own SDK for browsers
doesn't support secret-based clients for this reason. If you generate one,
every auth call fails with a `SecretHash` error, which is a confusing way to
learn this lesson.

**Why SRP, not USER_PASSWORD_AUTH:** SRP (Secure Remote Password) proves you
know the password without ever transmitting it — the client and server exchange
derived values instead. `USER_PASSWORD_AUTH` sends the plaintext password to
Cognito (inside TLS, so not catastrophic, but unnecessary). For a project whose
entire subject is detection and defence, taking the weaker option where the
stronger one is free is a bad look. `amazon-cognito-identity-js` uses SRP by
default.

### Token expiry

The defaults are fine, but know what they are, because they drive the
refresh logic in the app:

| Token | Default lifetime | Role |
|---|---|---|
| ID token | 1 hour | Who the user is. |
| Access token | 1 hour | What they may do. |
| **Refresh token** | **30 days** | Used to silently get new ID/access tokens. |

The 1-hour expiry is why the app can't just log you in and forget about it. In
`src/lib/auth/session.ts`, `CognitoUser.getSession()` is the refresh mechanism:
when the cached session is expired, it automatically exchanges the refresh
token for a fresh pair. Calling it on app load and before protected actions is
what prevents "worked fine for an hour, then silently broke mid-demo".

When the refresh token itself expires (30 days), nothing can save the session
and the user must log in again. That's expected — the app should handle it as
a clean redirect to `/login`, not an error.

---

## Step 3 — Collect the three values

You need exactly three things:

1. **User Pool ID** — pool overview page, looks like `us-east-1_AbC123XyZ`
2. **App client ID** — App clients list, a ~26-character alphanumeric string
3. **Region** — the first part of the pool ID (`us-east-1`)

Put them in `.env.local` (already gitignored):

```bash
NEXT_PUBLIC_COGNITO_USER_POOL_ID=us-east-1_AbC123XyZ
NEXT_PUBLIC_COGNITO_CLIENT_ID=xxxxxxxxxxxxxxxxxxxxxxxxxx
NEXT_PUBLIC_COGNITO_REGION=us-east-1
```

**On `NEXT_PUBLIC_`:** this prefix tells Next.js to inline the value into the
browser bundle. That's correct here and not a leak — a public app client ID and
pool ID are *designed* to be public, the same way an OAuth client ID is. They
identify which pool to talk to; they don't authorize anything. The actual
security boundary is the user's password and Cognito's own rate limiting.

These same three values go into the Vercel project's environment variables
when we deploy (chunk 12).

---

## Verifying the pool without logging in

You can confirm a pool is configured correctly before writing any app code, by
calling Cognito's public `InitiateAuth` endpoint directly. No credentials
needed — this is the same unauthenticated API the browser SDK uses.

**Check that `USER_PASSWORD_AUTH` is disabled** (and that the client exists):

```bash
curl -s -X POST "https://cognito-idp.<REGION>.amazonaws.com/" \
  -H "Content-Type: application/x-amz-json-1.1" \
  -H "X-Amz-Target: AWSCognitoIdentityProviderService.InitiateAuth" \
  -d '{"AuthFlow":"USER_PASSWORD_AUTH","ClientId":"<CLIENT_ID>",
       "AuthParameters":{"USERNAME":"probe@example.invalid","PASSWORD":"x"}}'
```

| Response | Meaning |
|---|---|
| `InvalidParameterException: USER_PASSWORD_AUTH flow not enabled` | ✅ Correct — client exists, weak flow is off |
| `ResourceNotFoundException` | ❌ Wrong client ID or region |
| A challenge or auth result | ❌ The plaintext-password flow is enabled; turn it off |

**Check SRP is enabled and there's no client secret:**

```bash
SRP_A=$(python3 -c "print('%x' % (2**1023 + 12345))")
curl -s -X POST "https://cognito-idp.<REGION>.amazonaws.com/" \
  -H "Content-Type: application/x-amz-json-1.1" \
  -H "X-Amz-Target: AWSCognitoIdentityProviderService.InitiateAuth" \
  -d "{\"AuthFlow\":\"USER_SRP_AUTH\",\"ClientId\":\"<CLIENT_ID>\",
       \"AuthParameters\":{\"USERNAME\":\"probe@example.invalid\",\"SRP_A\":\"$SRP_A\"}}"
```

| Response | Meaning |
|---|---|
| `ChallengeName: PASSWORD_VERIFIER` | ✅ SRP on, no client secret |
| `...configured with secret but SECRET_HASH was not received` | ❌ Client secret exists — recreate the client without one |
| `InvalidParameterException: USER_SRP_AUTH flow not enabled` | ❌ Enable the SRP flow |

### A nice thing this reveals

Run that second probe with an email that **doesn't exist** in the pool. A
correctly configured pool still returns a `PASSWORD_VERIFIER` challenge, with a
plausible-looking but fabricated `SALT` and `SRP_B`.

That's Cognito's **"prevent user existence errors"** setting doing its job: it
manufactures a fake challenge so that an unregistered email is
indistinguishable from a registered one. Without it, an attacker could use the
login endpoint to enumerate which emails have accounts — useful for targeted
phishing, and a common real-world finding.

It's on by default for new app clients. The app's error mapping
(`src/lib/auth/auth-errors.ts`) maps `UserNotFoundException` and
`NotAuthorizedException` to the identical user-facing string as a second layer,
so the leak doesn't reappear if that setting is ever changed.

### This pool's verified state

Probed on setup: client ID valid, `USER_PASSWORD_AUTH` disabled, `USER_SRP_AUTH`
enabled, no client secret, user-existence protection active. ✅

## Step 4 — Tell me the values

Once the pool exists, paste the pool ID, client ID and region into this chat
(they're safe to share — see above) or write them into `.env.local` yourself
and just say it's done. Then I'll build:

- `src/lib/auth/auth-client.ts` — thin wrapper over the Cognito SDK
- `src/lib/auth/session.ts` — session reads + `refreshIfNeeded()`
- `src/lib/auth/auth-context.tsx` — `useAuth()` for components
- login / signup / confirm forms
- `src/proxy.ts` — route protection

---

## Security notes for the README

Things worth being able to explain about this setup:

- **No client secret in a browser app** — and why a secret there is theatre.
- **SRP over plaintext password auth** — the free upgrade.
- **No Identity Pool** — least privilege; the frontend has no business holding
  AWS credentials.
- **Token lifetimes and silent refresh** — why 1-hour tokens don't mean hourly
  logins, and what happens when the 30-day refresh token finally dies.
- **Known gaps:** MFA is optional/off, and password policy relies on
  composition rules rather than breach-list checking. Both are scope decisions
  with real tradeoffs, not things that were missed.
