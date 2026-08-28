# TripWire — Project Spec

## What this app does

TripWire is a honeytoken-based breach detection dashboard. A honeytoken is a fake
credential, fake database row, fake file, or fake API endpoint planted somewhere a
legitimate user would never touch it — so any interaction with it is a near-certain
signal that an attacker is poking around. TripWire lets a user:

- Generate honeytokens of a few types (fake AWS access key, fake database row, fake
  decoy file like `passwords.txt`, fake API endpoint)
- See all their deployed tokens on a dashboard, with a status of `armed`, `triggered`,
  or `disabled`
- Get an event feed when a token is triggered — timestamp, source IP, geolocation,
  user agent — visualized as a time-series chart and a map of trigger locations
- Log in / sign up so each user only sees their own tokens

This is a two-person project. **Person A** owns the real AWS backend (Lambda listeners
that detect a trigger, honeytoken generation logic, DynamoDB/Postgres storage,
SES/SNS/Slack alerting) — not started yet. **I (Person B)** own everything in this repo:
the dashboard, the "deploy a honeytoken" wizard, the event/timeline visualization, auth,
frontend deployment, and the per-token-type "how to plant this" docs.

Because Person A hasn't started, this repo is built against a **mock API** — real UI,
real auth, fake data — designed so that when the real backend exists, only the mock
layer gets swapped out, not the components that use it.

## Tech stack

| Concern | Choice | Why |
|---|---|---|
| Framework | Next.js (App Router) + TypeScript | Structure/routing conventions, trivial Vercel deploy |
| Styling / components | Tailwind CSS + shadcn/ui | Fast to build with, looks polished out of the box |
| Data fetching | TanStack Query | Gives correct loading/error/cache behavior now, against mocks, with zero query-layer changes needed later |
| Forms | react-hook-form + zod, shadcn `Field`/`FieldGroup`/`FieldError` primitives | Typed, validated forms; this shadcn version (`base-nova` style, Base UI-based) replaced the old RHF-coupled `Form` component with framework-agnostic `Field` building blocks wired to RHF manually |
| Charts | Recharts | Time-series chart of trigger events |
| Map | react-leaflet + OpenStreetMap tiles | Geo-map of trigger IPs, no API key needed |
| Auth | AWS Cognito via `amazon-cognito-identity-js` | Real auth (not mocked), matches Person A's AWS backend, lighter than full Amplify |
| Hosting | Vercel | Live from day one, trivial CI/CD for Next.js |
| Tests | Vitest | Guards the api swap seam and seed-data integrity; `npm run check` runs typecheck + lint + tests |

**Why not full Amplify for auth:** Amplify's `Auth` category assumes it also owns your
API calls, which conflicts with our hand-rolled, swappable mock API layer. We only need
auth, so we use the lighter SDK Amplify itself wraps internally.

**shadcn composition pattern (`base-nova`/Base UI):** components that need to render as
a different element (e.g. a `SidebarMenuButton` that's really a `next/link` `<Link>`)
take a `render={<Link href="..." />}` prop, not the classic Radix `asChild`+`children`
pattern. `SidebarMenuButton render={<Link href={url} />}>{children}</SidebarMenuButton>`
merges the button's behavior/classes onto the `<Link>` and renders `children` inside it.
Expect this again in the wizard (radio/toggle groups) and any dialogs.

## Mock API contract

Everything the UI reads/writes goes through `src/lib/api/tokens.ts` and
`src/lib/api/events.ts`. Today those files read from local JSON in `mocks/data/`;
later, only their internals change to real `fetch` calls — no component, hook, or type
changes needed. Full type definitions live in `src/lib/api/types.ts`.

### Core types

**Token**
```ts
{
  id: string;                    // "tok_9f2ac1"
  name: string;                  // user-given label
  type: "aws-access-key" | "database-row" | "decoy-file" | "api-endpoint";
  status: "armed" | "triggered" | "disabled";
  createdAt: string;             // ISO 8601
  lastTriggeredAt: string | null;
  triggerCount: number;
  alertChannels: ("email" | "sns" | "slack")[];
  metadata: TokenMetadata;       // discriminated union, per-type fields
  tags: string[];
}
```

**TriggerEvent**
```ts
{
  id: string;                    // "evt_4a1c.."
  tokenId: string;
  tokenType: Token["type"];
  timestamp: string;             // ISO 8601
  sourceIp: string;
  geolocation: { country: string; countryCode: string; city: string; lat: number; lng: number };
  userAgent: string;
  requestDetails?: { method?: string; path?: string; headers?: Record<string, string> };
  alertsSent: ("email" | "sns" | "slack")[];
  severity: "info" | "warning" | "critical";
}
```

### Endpoints (mocked today, real shape for later)

- `GET /tokens` — params: `status?, type?, search?, page?, pageSize?` → `{ tokens: Token[], total, page, pageSize }`
- `GET /tokens/:id` — → `{ token: Token }` (powers `tokens/[id]/page.tsx`; 404/null if not found or not owned by the caller)
- `POST /tokens/deploy` — body: `{ name, type, alertChannels, tags?, config }` (config is
  a discriminated union matching the chosen type's fields) → `{ token: Token, snippet: string, downloadUrl?: string }`
- `PATCH /tokens/:id` — body: `{ status: Token["status"] }` → `{ token: Token }` (used by the dashboard's disable/re-arm action — this is currently the only way a token's status changes outside of a real trigger event)
- `GET /events` — params: `tokenId?, from?, to?, severity?, page?, pageSize?` → `{ events: TriggerEvent[], total, page, pageSize }`

No endpoint takes a `userId` param — scoping to "my tokens only" happens via the auth
token (Cognito access token on the request), never a client-supplied id. The mock layer
has to actually simulate this (see chunk 4 note below) rather than just serving one
shared list, so we're testing real per-user isolation, not assuming it.

Full prose version with example JSON payloads: `docs/architecture/mock-api-contract.md`
(written alongside the actual types in chunk 4).

### Working with the mock layer

- **Latency.** Every mock call awaits `simulateLatency()` so loading states are
  real during development. Tune it with `NEXT_PUBLIC_MOCK_LATENCY` in
  `.env.local` — `0` for instant, `1` for the default 300-900ms, `3` for slow
  (handy when checking a spinner). Always `0` under test.
- **Switching users.** `setCurrentMockUserId()` in `src/lib/mocks/current-user.ts`
  flips the acting user, so per-user isolation can be verified by hand as well
  as by test.
- **Tests.** `npm run check` = typecheck + lint + tests. The suite in
  `src/lib/api/*.test.ts` covers scoping, filtering, pagination, the
  404-not-403 rule, and cross-file consistency between `tokens.json` and
  `events.json` (trigger counts, timestamps, and token types must agree) — so
  expanding the seed data in chunk 9 can't silently desync it.

## Folder structure

```
tripwire/
├── PROJECT_SPEC.md              (this file)
├── README.md
├── .env.local.example
├── docs/
│   ├── token-types/              # "how to plant this" docs, one per token type
│   ├── architecture/mock-api-contract.md
│   └── cognito-setup.md
├── mocks/data/                   # tokens.json, events.json — hand-authored fake data
├── src/
│   ├── app/
│   │   ├── (auth)/{login,signup,confirm}/page.tsx
│   │   └── (dashboard)/{dashboard,tokens/[id],deploy,events}/page.tsx
│   ├── components/{ui,shared,dashboard,wizard,events,auth}/
│   ├── lib/
│   │   ├── api/          # types.ts, tokens.ts, events.ts, client.ts — THE SWAP SEAM
│   │   ├── mocks/        # delay.ts, token-generators.ts, seed.ts
│   │   └── auth/         # cognito-config.ts, auth-client.ts, session.ts, auth-context.tsx
│   ├── hooks/             # use-tokens.ts, use-events.ts, use-auth.ts
│   └── proxy.ts           # route-protection pre-check (Next.js 16 renamed middleware.ts -> proxy.ts)
```

## Build sequence

We build this in small, reviewable chunks — one feature at a time, explained, tested,
and committed before moving to the next:

1. Node install ✅
2. `PROJECT_SPEC.md` ✅ (this doc)
3. Scaffold Next.js app + shadcn init + git + GitHub + Vercel deploy skeleton
4. Mock API contract + mock data layer (`lib/api/types.ts`, `mocks/data/tokens.json`, `lib/mocks/*`, `lib/api/tokens.ts`)
   - **Note:** `lib/mocks/seed.ts` must model *multiple* fake users, each with their own
     separate token/event lists (not one shared pool), and the mock `getTokens()`/`getEvents()`
     must filter by the "current" mock user. This is how we actually exercise per-user
     isolation now instead of assuming the real backend will handle it later.
5. App shell (sidebar/topnav, route skeleton)
6. Dashboard token list (real feature #1)
   - **Note:** include a disable/re-arm action (button + confirm) on each token card,
     wired to `PATCH /tokens/:id`. This is the only way `status` reaches `"disabled"`
     in the current design, so it can't be skipped or deferred to polish.
7. Cognito setup + auth screens
   - **Note:** explicitly plan for access/ID token refresh here, not just login/logout.
     Cognito access tokens expire in ~1 hour; `lib/auth/session.ts` needs a
     `refreshIfNeeded()` (using the stored refresh token via
     `CognitoUser.refreshSession`) called on app load and before/around token expiry —
     otherwise we get silent session expiry as a bug discovered late, mid-demo.
   - **Note (Next.js 16):** the route-protection file is `proxy.ts`, not `middleware.ts`
     (renamed in Next.js 16; `export function proxy(request)` instead of `middleware`).
     The tiny route handler that sets the `has_session` cookie must `await cookies()` —
     Next.js 16 removed the synchronous fallback for `cookies()`/`headers()`/`params`.
8. Deploy wizard (4 steps)
   - **Note:** `aws-access-key` tokens have two modes (confirmed with Person A —
     see `docs/token-types/aws-access-key.md`):
     - `simulated` (**default**) — a fabricated, inert key. Creates no AWS
       resources. Its generated string must be *structurally invalid* (hyphens
       break the `AKIA` + 16-alphanumeric pattern) so a fake key committed to a
       public repo can't trip GitHub secret scanning and AWS's automated
       leaked-credential quarantine.
     - `live` — Person A's backend provisions a real IAM user with a deny-all
       permissions boundary; detection comes from CloudTrail logging the denied
       API call. A real credential, so the invalid-format rule does *not* apply
       (and must not — it has to be a genuine key).
   - **Contract:** `mode` is on `AwsKeyMetadata` and `DeployTokenConfig` as of
     chunk 7. The wizard offers **simulated only**; `live` is shown but
     disabled ("needs Person A's backend"), so no demo click can provision real
     AWS resources.
9. Event feed: table → chart → map, with hand-authored `events.json`
10. Per-token-type docs
    - `docs/token-types/aws-access-key.md` — **written early** (during chunk 7),
      since Person A's two-mode design landed then. Covers both modes, the
      secret-scanning hazard, CloudTrail detection, the `sts:GetCallerIdentity`
      nuance (it can't be denied by IAM policy, so an attacker's first recon
      call succeeds and is logged), placement guidance, and false-positive
      sources. Remaining docs: `database-row.md`, `decoy-file.md`,
      `api-endpoint.md`.
11. Polish pass: loading/empty/error states, dark mode, responsive
12. Prod smoke test against the live Vercel URL

## Status

Chunks 1-7 complete. Auth is real (AWS Cognito) end to end: signup → emailed
code → confirm → login → protected routes → logout, with proactive token
refresh and an open-redirect-guarded `?next=` return path. Token data is still
mocked; the dev-only sidebar switcher picks which seeded account to view, so
per-user isolation is demonstrable live.

Chunk 8 complete: the deploy wizard is fully wired at `/deploy` — choose type
→ configure → review → generate → result, all four token types, with the
client-side download for decoy files working. Next up is chunk 9 (event
feed: table → chart → map). This doc is updated whenever a decision here
changes.

### Wizard build notes (chunk 8b)

- **RHF's generics are invariant, and `Control<any>` is not a true escape
  hatch.** A concretely-typed `Control<SomeStepValues>` fails to satisfy even
  `Control<any>` (it's a generic *instantiation*, still structurally
  constrained), let alone `Control<CommonFieldsValues>`. `common-fields.tsx`
  (shared across all 4 configure forms) types its props as bare `any`
  instead — the actual bottom type — and casts back to a concrete
  `FieldErrors<CommonFieldsValues>` internally so the JSX still gets
  field-name checking. Every parent form still gets full validation via its
  own `commonFieldsSchema.extend(...)` schema.
- **Two real bugs the tests caught, not code review:**
  1. `configure-db-row.tsx` set `aria-invalid` on each field-array row's
     inputs but never rendered the actual `FieldError` text — a failing row
     would show a red border with zero explanation. Caught because the test
     asserting the error message timed out.
  2. Clicking **Back** from any configure step discarded everything typed,
     because `wizard-shell.tsx` only saved common fields on a valid
     `onNext` submit, never on `onBack`. This contradicted the wizard's own
     stated design (common fields persist across a type change). Fixed by
     having every configure form's Back button report `form.getValues()`
     (current, possibly-invalid values) rather than firing a bare signal.
- **`Button`'s `render={<Link/>}` composition changes accessible role.**
  Base UI's `Button` defaults `nativeButton: true` and warns when composed
  onto a non-`<button>` element. Setting `nativeButton={false}` silences the
  warning but makes the element report `role="button"` instead of the
  anchor's native `role="link"` — objectively worse for a navigation link
  (loses "open in new tab", right-click affordances, etc. for screen reader
  users). The correct fix, matching shadcn's own convention: style the
  `<Link>` directly with `buttonVariants({...})` instead of composing
  through `Button`. Fixed in all 4 places this pattern existed (3 dated back
  to chunks 6-7, only surfaced now because a console warning doesn't fail a
  test by itself — the wizard-shell integration test happened to render the
  first one of these paths that path-crossed a `screen.getByRole` assertion).

### Decoy-file downloads: a real architecture finding (chunk 8a)

First attempt gave `DecoyFileMetadata.downloadUrl` a value like
`/api/decoys/:id`, backed by a Next.js route handler reading an in-memory
store that `deployToken()` wrote to. Unit tests for it passed. It 404'd every
time against an actually-running dev server.

Cause: `deployToken()` is a plain function imported into `"use client"`
components, so in real usage it executes **in the browser**, not on the Node
server — true of the whole mock layer, by design (it's the code that becomes
real `fetch()` calls later). A route handler can only run server-side. A
browser-side write is invisible to it; they're different processes. The
Vitest suite never caught this because it calls `deployToken()` and the route
handler in the same process, hiding the exact split that a real HTTP request
exposes.

Fix: `downloadUrl` is now optional and left `undefined` in mock mode. Decoy
files download exactly once, immediately, via a client-side Blob built from
`DeployTokenResponse.snippet` (which equals the file content) in the wizard's
result step — no network round trip, no storage, nothing that can 404. Real
re-download from the token detail page waits for Person A's backend to
populate a genuine `downloadUrl` (e.g. a presigned S3 link).

**Lesson for later chunks:** a unit test exercising multiple layers together
is not proof that a real client/server boundary works. Any mock feature that
implies a Route Handler, `proxy.ts`, or anything else server-only needs an
actual running-server check before being trusted, the way `docs/cognito-setup.md`
already verifies Cognito against the live pool instead of only mocking it.

### Auth architecture (chunk 7)

Two layers of route gating, and it matters which is which:

- `src/proxy.ts` (Next.js 16's renamed `middleware.ts`) reads a marker cookie
  that holds **no token and no PII**, purely to redirect before the shell
  paints. It is a UX optimization, **not** the security boundary — the cookie
  is forgeable.
- `RequireAuth` is the real check: a valid Cognito session, refreshed if
  stale. It also clears the marker cookie when there's no session, which is
  how a stale cookie self-heals rather than causing a redirect loop.

Verified by forging the cookie against a running server: the response is 200
but contains only skeleton markup — no token data leaks. Forging it buys an
empty shell.

### Visual verification (added during chunk 11)

There's no browser tool in this environment, so the polish pass was verified
by actually screenshotting the running app:

- **Quick checks:** `firefox --headless --profile "$(mktemp -d)" --screenshot
  out.png --window-size=1400,900 URL`. Captures at the `load` event, so it
  shows loading skeletons rather than hydrated content — fine for layout and
  colour, useless for charts.
- **Hydrated checks:** installed `playwright` ad hoc (`npx playwright install
  firefox`), scripted `waitUntil: "networkidle"` + `waitForSelector` on real
  content, set the `tripwire_has_session` cookie to pass `proxy.ts`, and used
  `colorScheme: "dark"` for the dark pass. This is the only way to see the
  Recharts chart and the Leaflet map, both of which render client-side only.
  Playwright was uninstalled afterwards rather than left as an unused
  dependency.
- To screenshot authenticated routes, `src/proxy.ts` was temporarily moved
  aside and the `NEXT_PUBLIC_COGNITO_*` vars blanked (which makes
  `RequireAuth` pass through). Both restored immediately after.

**This caught three real bugs no test would have** — see the chunk 11 commit
message. Worth repeating the lesson: unit tests verify behaviour, not that
the thing looks right or even renders.

### Testing note (added during chunk 6)

No browser tool is available in this environment, so UI verification uses
React Testing Library + jsdom component tests instead of manual clicking —
real renders, real simulated clicks (`@testing-library/user-event`), against
the real mock api layer (not mocked functions), with a final read-back to
confirm persistence. See `src/components/dashboard/*.test.tsx` for the
pattern (`renderWithQueryClient` in `src/test/`). Two Vitest 4 gotchas hit
along the way, worth knowing for future test files:
- `environmentMatchGlobs` (config-level per-path test environment) was
  removed in Vitest 4. Use a `// @vitest-environment jsdom` docblock at the
  top of the file instead.
- RTL's automatic `afterEach(cleanup)` only self-registers when it finds a
  global `afterEach`, which requires `test.globals: true`. Without that, add
  `afterEach(cleanup)` explicitly — done once in `vitest.setup.ts` here.
- **Vitest does not load `.env.local`.** That's a Next.js convention, and Vite
  only exposes `VITE_`-prefixed vars anyway. Tests that need real config must
  set `process.env` themselves *before* importing the module under test
  (module-scope reads happen at import time). Not an issue for normal tests,
  which stub the auth layer — but it silently turns a "live" check into a
  config error that looks like a network failure.
- jsdom has no layout engine, so `document.elementFromPoint` is missing;
  `input-otp` calls it from a timer, producing an unhandled error *after* the
  triggering test finishes. Polyfilled to return null in `vitest.setup.ts`.
