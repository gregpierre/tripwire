# Honeytoken type: API endpoint

A URL that looks like a real internal API route — `/v1/admin/export`,
`/api/v2/invoices/bulk` — referenced somewhere an attacker will find it, but
called by nothing. Any request to it is someone acting on information they
shouldn't have, or probing for routes that shouldn't exist.

Of the four token types this is the one with the **cleanest signal**. The
others depend on a file being opened or a credential being used, both of which
can happen ambiguously. An HTTP request to a route no client is programmed to
call is close to unambiguous — and it arrives with the requester's IP, user
agent, headers, and exact path attached.

---

## What it detects

**Reconnaissance and the use of stolen documentation.** Specifically:

- An attacker who read your API docs, a stale Swagger file, or a wiki page
  and is now trying the endpoints they found
- Directory and route brute-forcing (`dirb`, `ffuf`, `gobuster`), which will
  hit it if the path is guessable
- A compromised third party using integration docs you sent them
- An insider poking at admin functionality they know about but shouldn't use
- A leaked API client, mobile app teardown, or decompiled binary containing
  the route

The richness of what you learn is the differentiator. A decoy file tells you
"someone opened it". An endpoint hit tells you the method, the full path
*including query parameters*, the headers, the user agent, and the source
IP — enough to distinguish an idle scanner from someone who knows exactly
what they're asking for.

That distinction is visible in this repo's own demo data: a request for
`/v1/admin/export` is a probe, while
`/v1/admin/export?format=json&limit=10000` is someone trying to page out the
whole dataset. Same endpoint, very different intent.

---

## How detection actually works

The endpoint has to resolve somewhere that logs the request. Person A's
backend fronts these with a listener (Lambda / Cloud Function behind API
Gateway) that records the request and returns a plausible response.

**What it returns matters.** The listener should not return an obvious "you
found a honeypot" page:

- **A 401 or 403** is usually the best default. It's what a real protected
  admin route returns to an unauthenticated caller, it invites the attacker
  to go looking for credentials (potentially finding your *other*
  honeytokens), and it gives away nothing.
- **A slow 500** is a reasonable alternative — it reads as a broken internal
  service rather than a trap.
- **A 200 with fabricated data** produces the strongest engagement signal, but
  it's the riskiest: if the attacker acts on fake data, you've moved from
  detection into deception, and you should be deliberate about that rather
  than stumbling into it.
- **A 404 is the one to avoid.** It tells the attacker the route doesn't
  exist, so they stop — and you lose every follow-up request you'd otherwise
  have collected.

---

## How to plant it

Unlike the other three types, "planting" here means **making the route
discoverable** — the endpoint exists whether or not anyone knows about it, so
the work is seeding the reference.

**Make the path plausible and boring.** It should match your real API's
conventions: same versioning scheme, same casing, same pluralisation. If your
real routes are `/api/v2/…`, a honeytoken at `/v1/admin/export` looks
out of place to anyone paying attention.

**Aim at high-value-sounding functionality.** `export`, `bulk`, `admin`,
`internal`, `debug`, `backup`. These are the words an attacker greps
documentation for.

**Do not link it from anything real.** No reference in live client code, no
entry in the router your app actually uses. If a real client can reach it,
a real client eventually will.

### Where to reference it

- **A stale Swagger/OpenAPI file** left in an internal wiki — one of the most
  realistic vectors, because genuinely outdated API docs are everywhere.
- **An internal wiki page** describing a "legacy admin process".
- **A vendor or partner integration PDF** — this one is particularly
  informative: if it fires, you've learned something specific about *which*
  third party leaked, since each partner can get a distinct endpoint.
- **A commented-out line in a repo** an attacker might clone.
- **A Postman collection or `.http` file** in a shared drive.
- **Nowhere at all.** An unreferenced endpoint with a guessable path still
  catches brute-forcers, and any hit is guaranteed to be a scan rather than
  someone acting on a leaked document. This is a legitimate deployment, just a
  different detection goal.

### What to avoid

- **Uptime monitors, health checkers, and synthetic tests.** If any of these
  are configured to sweep your routes, they'll hit the honeytoken constantly.
  Check before deploying, not after.
- **Anything in your real router or client bundle.**
- **Paths that a legitimate 404-handler or SPA catch-all would swallow** —
  make sure the request actually reaches the listener.
- **A public repo**, for the usual reason: the endpoint gets indexed, scanned,
  and hit by background internet noise, drowning the real signal.

Record where you referenced it in the token's **placement hint** — "listed in
the vendor integration PDF sent to third parties" turns a future alert into
an immediate lead.

---

## Limitations and false positives

- **Internet background noise.** Any publicly-reachable URL gets scanned
  constantly by bots probing common paths. If your honeytoken path is
  guessable *and* public, expect hits that mean nothing. Either accept a
  noisier baseline, or use an unguessable path so that any hit implies a
  leaked reference — the tradeoff is real and worth choosing deliberately.
- **Your own monitoring.** Uptime checks, crawlers, and security scanners you
  run yourself will trigger it.
- **Preview and link-expansion bots.** Paste the URL into Slack, Teams, or a
  ticket and the platform will fetch it to build a preview — an alert caused
  entirely by discussing the honeytoken. Genuinely surprising the first time.
- **Source IP is weak evidence.** It's usually a VPN, proxy, Tor exit, or
  cloud NAT. Useful as a correlation key across events; close to useless as
  attribution. The event map says this too, and means it.
- **It only catches people who try the route.** An attacker who reads your
  docs and quietly notes the endpoint for later generates nothing.

**And your own testing** — verifying the endpoint responds will trigger it.
That's what the `disabled` status is for.
