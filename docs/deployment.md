# Deployment

TripWire deploys to Vercel as a standard Next.js app. There is no build
configuration to write — the parts that need care are the environment
variables and the Cognito settings that reference the deployed URL.

## Prerequisites

Both steps below need **your** credentials, so they can't be automated:

- A GitHub account (to host the repo)
- A Vercel account (sign in with GitHub is simplest)

---

## 1. Push to GitHub

The repo is initialised with all work committed on `main`, but has no remote.

```bash
# Create an empty repo on github.com (do NOT initialise it with a README),
# then from the project root:
git remote add origin git@github.com:<you>/tripwire.git
git push -u origin main
```

If SSH isn't set up on this machine (`ssh -T git@github.com` fails with
`Permission denied (publickey)`), either add an SSH key, or use HTTPS with a
personal access token:

```bash
git remote add origin https://github.com/<you>/tripwire.git
git push -u origin main   # username = your handle, password = a PAT
```

### Before pushing publicly

Already verified in this repo, but worth re-checking if you add anything:

```bash
git ls-files | grep '\.env'          # must return nothing but .env.local.example
git grep -nIE "AKIA[A-Z0-9]{16}"     # must return nothing
```

`.env.local` is gitignored. Every generated honeytoken key is deliberately
hyphenated so it can't match the AWS pattern — see
`docs/token-types/aws-access-key.md` for why that matters.

---

## 2. Deploy to Vercel

### Option A — dashboard (recommended)

1. vercel.com → **Add New… → Project** → import the GitHub repo.
2. Framework preset should auto-detect **Next.js**. Leave build settings alone.
3. Add the environment variables below **before** the first deploy.
4. Deploy.

### Option B — CLI

```bash
npx vercel login
npx vercel link
npx vercel env add NEXT_PUBLIC_COGNITO_USER_POOL_ID production
npx vercel env add NEXT_PUBLIC_COGNITO_CLIENT_ID production
npx vercel env add NEXT_PUBLIC_COGNITO_REGION production
npx vercel --prod
```

### Environment variables

| Variable | Value | Required |
|---|---|---|
| `NEXT_PUBLIC_COGNITO_USER_POOL_ID` | e.g. `us-east-1_EdEnINLFE` | Yes |
| `NEXT_PUBLIC_COGNITO_CLIENT_ID` | your app client id | Yes |
| `NEXT_PUBLIC_COGNITO_REGION` | e.g. `us-east-1` | Yes |
| `NEXT_PUBLIC_MOCK_LATENCY` | omit in production | No |

Set all three for **Production**, and for Preview too if you want preview
deploys to authenticate.

These are `NEXT_PUBLIC_` and therefore visible in the browser bundle. That's
correct, not a leak: a public pool id and app client id are designed to be
public, exactly like an OAuth client id. They identify *which* pool to talk
to; they authorise nothing. See `docs/cognito-setup.md`.

**If the variables are missing**, the app still builds and runs — it just
renders "Auth not configured" and lets you through to the (mocked) dashboard,
because `RequireAuth` deliberately doesn't gate when Cognito is unconfigured.
Convenient for a preview link; not what you want in production.

---

## 3. Attach a custom domain

Vercel's generated `*.vercel.app` URL is permanent. A custom domain is added
*alongside* it, not instead of it — which is the source of the one real gotcha
below.

1. Vercel project → **Settings → Domains** → add `tripwires.cc`.
2. Create the DNS records Vercel shows you at your registrar:
   - apex (`tripwires.cc`) → an **A** record to Vercel's anycast IP, or an
     `ALIAS`/`ANAME` if the registrar supports one.
   - `www` → a **CNAME** to `cname.vercel-dns.com`.

   Or point the nameservers at Vercel and let it manage both records.
3. Wait for the domain to verify. Propagation is usually minutes; the TLS
   certificate is issued automatically once the records check out.
4. Mark one form as **primary** so the other 301-redirects to it. Serve one
   canonical hostname, not two.

Nothing changes in Cognito. Because the app talks to the SDK directly instead
of the Hosted UI, no callback URL is tied to the domain — see the next section.

### The old URL still resolves, and CORS will not

`tripwire-ten.vercel.app` keeps serving the same deployment after the custom
domain is attached, so every link already shared still loads. But the backend's
allowlist is an exact list of origins (`cors_origins` in
`backend/infra/terraform/terraform.tfvars`). If the new domain is the only
entry, the dashboard loaded from the old URL renders perfectly and then fails
every API call — which reads as a broken backend, not as a CORS rejection.

Keep both listed while the domain settles, and drop the old one deliberately:

```hcl
cors_origins = ["https://tripwires.cc", "https://tripwire-ten.vercel.app"]
```

Editing that file changes nothing by itself; the allowlist only moves on the
next `terraform apply`.

---

## 4. Cognito settings for the deployed URL

The app uses the Cognito SDK directly rather than the Hosted UI, so there are
**no callback URLs to configure** — nothing redirects to Cognito and back.
Sign-up, confirmation, and login all happen against the SDK from your own
pages. This is one of the payoffs of skipping the Hosted UI.

What does still need attention:

- **Email delivery.** A pool using "Send email with Cognito" is capped at ~50
  messages/day, which is fine for a demo. Anything real needs SES.
- **Password policy and MFA** are pool-level and apply to the deployed app
  exactly as they do locally.

---

## 5. Verify the deployment

Do these against the live URL, not localhost:

1. **Signed-out routing.** Visit `/dashboard` — it should redirect to
   `/login?next=%2Fdashboard`. This proves `proxy.ts` runs on Vercel.
2. **Full auth round trip.** Sign up → receive the emailed code → confirm →
   log in → land on the dashboard → log out. This is the one flow that
   genuinely cannot be verified locally, because it needs a real inbox.
3. **The `?next=` return path.** From signed out, hit `/events`, log in, and
   confirm you land on `/events` rather than `/dashboard`.
4. **Map tiles.** Open `/events` and confirm OpenStreetMap tiles load over
   HTTPS. They do locally; a mixed-content or CSP problem would only show up
   on a deployed origin.
5. **Both themes.** Toggle light/dark in the sidebar footer.

### Known production difference

The dev-only mock account switcher in the sidebar **disappears in production**
— it's behind a `process.env.NODE_ENV === "production"` early return, which
the bundler eliminates. In production every signed-in user sees the seeded
`usr_demo` dataset, since there is no real backend yet to give them data of
their own. That's expected for this stage and documented in the README.

---

## Pointing the dashboard at the deployed backend

The backend stack is deployed by Terraform (`backend/infra/terraform/`). After
`terraform apply`, the value the dashboard needs is:

```
NEXT_PUBLIC_API_BASE_URL = <terraform output management_api_url>
```

That is the **management** API, not the listener, and it takes no trailing
slash. Set it in the Vercel project's environment variables and redeploy —
Next.js inlines `NEXT_PUBLIC_*` at build time, so an existing deployment will
not pick it up.

Leaving the variable **unset** is a supported state, not a broken one: the app
falls back to the seeded fixtures. That is deliberate for a public demo URL,
which otherwise depends on a backend being up and costs money to keep running.

The concrete deployed values are kept in `DEPLOYMENT.local.md`, which is
gitignored. The listener URL is embedded in every generated honeytoken, so
publishing it would let anyone who finds a planted token identify it as a
decoy by searching for the hostname.

### Two things Terraform cannot finish for you

- **SES sender verification.** `alert_from_email` must be a verified SES
  identity, and a sandboxed account can only send *to* verified addresses
  (200/day). Verification requires clicking a link in the inbox.
- **SNS subscription confirmation.** The ops-alarm subscription is created in
  `PendingConfirmation` and stays there until the emailed link is clicked.
  Until then, stack-health alarms fire into nothing.

### New-account gotcha: Lambda concurrency

A fresh AWS account is capped at **10** concurrent Lambda executions, and AWS
refuses to let the unreserved pool fall below 10 — so any
`reserved_concurrent_executions` fails with `InvalidParameterValueException`.
Set `listener_reserved_concurrency = -1` until the quota is raised.

This is not a loss of protection on such an account: the account-wide cap of 10
is stricter than the reservation would have been. Request an increase with:

```bash
aws service-quotas request-service-quota-increase \
  --service-code lambda --quota-code L-B99A9384 --desired-value 1000
```

then set the variable back to `20`.
