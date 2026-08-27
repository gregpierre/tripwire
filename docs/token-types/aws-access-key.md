# Honeytoken type: AWS access key

A fake AWS credential planted where an attacker who has gained a foothold will
go looking. Nobody legitimate has a reason to touch it, so any use of it is a
high-confidence signal that someone is going through your environment.

This is usually the highest-value honeytoken type, because stolen cloud
credentials are one of the most common paths from "compromised a laptop" to
"owns the infrastructure". An attacker who lands on a developer machine or a
build server checks `~/.aws/credentials` almost immediately.

---

## Two modes

TripWire supports two implementations of this token type. They detect
different things, carry different risks, and are worth understanding as a pair
— the difference between them is most of the interesting engineering.

| | **Simulated** (default) | **Live** |
|---|---|---|
| What the key is | A fabricated string that only *looks* like an AWS key | A genuine IAM access key for a real IAM user |
| AWS resources created | None | One IAM user + access key, with a deny-all permissions boundary |
| What can actually use it | Nothing — it isn't a real credential | The real AWS API, but every call is denied |
| Detection mechanism | Only the surrounding decoy (e.g. a canary URL in the same file) | CloudTrail records the API call |
| Detects an attacker who… | …opens or exfiltrates the file it sits in | …actually *tries the credential* against AWS |
| Cost / blast radius | Zero | Near zero, but it is a real credential and a real IAM principal |
| Good for | Demos, screenshots, learning the workflow | A genuine deployment where you want real detection |

**We default to `simulated`** so that using TripWire — including running the
demo — never provisions real AWS resources in anyone's account. `live` is the
more advanced path and is worth demoing separately, deliberately, in an account
you own.

---

## Simulated mode

### How it works

TripWire generates a string shaped like an AWS access key ID and hands it to
you to plant. Nothing is registered with AWS; the string is inert.

Because the key itself can never "fire", **detection has to come from
somewhere else** — normally the file it's planted in. A simulated key inside a
decoy `credentials` file works because the *file* is also a honeytoken (see
`decoy-file.md`): opening it triggers the alert, and the key is what makes the
file convincing enough to be worth opening.

This is the important limitation to be honest about: simulated mode detects
**file access**, not **credential use**. An attacker who copies the file and
tries the key a week later on their own machine generates no signal at all.

### Why the key is deliberately not a valid AWS format

Real AWS access key IDs match `AKIA` followed by exactly 16 uppercase
alphanumerics. TripWire's simulated keys deliberately **break** that pattern —
we insert hyphens, e.g.:

```
AKIA-TW7X2QMD-DECOY41
```

It still reads as an AWS key to a human attacker skimming a file, but it cannot
match the regex that automated scanners use.

This matters because of a specific, easy-to-hit failure mode:

1. You commit a realistic-looking fake key to a public GitHub repo — perhaps
   in this very project's example data, or a blog post, or a screenshot's
   accompanying gist.
2. **GitHub secret scanning** matches the pattern and reports it to AWS as a
   potentially leaked credential.
3. AWS's automated leaked-credential response kicks in: it attaches the
   `AWSCompromisedKeyQuarantine` policy to the associated IAM principal and
   opens a support case.

Nothing was actually leaked — the key was never real — but you've now
generated a security incident, wasted a vendor's automated response, and
potentially had a real IAM user quarantined if the fabricated string happened
to collide with a live one. Making the format structurally invalid costs
nothing and removes the entire class of problem.

The general lesson, which is the interesting part: **fake security artifacts
still interact with real security systems.** Anything realistic enough to fool
a human is realistic enough to trip automation. Design decoys so they're
convincing to the target and obviously synthetic to the machinery.

---

## Live mode

### How it works

Person A's backend provisions a real IAM user, attaches a **permissions
boundary that denies everything**, and issues a real access key pair.

A permissions boundary is the right primitive here rather than just "attach no
policies". A boundary sets the *maximum* permissions the principal can ever
have — so even if someone later attaches an over-permissive policy to that
user by mistake, or an attacker with IAM write access tries to escalate it, the
effective permission set stays empty. It fails closed.

The key is therefore genuinely usable in the sense that AWS recognises it, and
genuinely harmless in the sense that it can do nothing.

### Detection via CloudTrail

The point of a real credential is that **AWS logs attempts to use it, including
the ones it denies.** When an attacker runs anything against the key, CloudTrail
records an event naming that IAM user, typically with
`errorCode: AccessDenied`. An EventBridge rule matching that principal fires a
Lambda, which records the trigger and sends the alert.

So live mode detects the thing simulated mode can't: an attacker who took the
credential away and tried it later, from their own infrastructure. The event
also carries their source IP and user agent, which is exactly the data the
TripWire event feed is built to display.

### The `sts:GetCallerIdentity` detail

One nuance worth knowing, because it makes this technique work better than you
might expect: **`sts:GetCallerIdentity` cannot be denied by IAM policy.** It
always succeeds for any valid credential.

That is usually the *first* thing an attacker runs against a key they've found
— it's the AWS equivalent of `whoami`, the standard way to check whether a
credential is live and what it belongs to. Which means:

- The attacker's opening move succeeds, so the credential looks real to them
  and they keep going, generating more events.
- It's logged in CloudTrail like anything else.

A deny-all honeytoken key therefore behaves convincingly during exactly the
recon step an attacker performs first, while remaining incapable of doing
anything.

### Operational cautions for live mode

- **Never commit a live key anywhere public.** Unlike simulated keys, these
  *do* match the scanner pattern — because they're real. GitHub secret
  scanning will report them and AWS will quarantine the IAM user, killing your
  honeytoken. Live keys belong in the environment you're defending, not in a
  repo.
- **CloudTrail must actually be on** in the relevant region/account, with
  management events recorded, or nothing is detected.
- **There is real ingestion lag.** CloudTrail delivery is typically a few
  minutes, not instant. Alerts from live mode are near-real-time, not
  real-time — worth stating plainly rather than overselling.
- **It creates a real IAM principal**, which will show up in your account's
  IAM inventory and any compliance tooling. Name it clearly (and document it)
  so a future auditor doesn't flag it as an unexplained unused user — or worse,
  "cleans it up".

---

## How to plant it

Placement is most of the value. A honeytoken in a location nobody would look
never fires; one in a location legitimate tooling touches fires constantly.
Aim for **plausible to an attacker, untouched by automation.**

Good placements:

- **`~/.aws/credentials` as an extra named profile** on a jump box, bastion,
  or build server — e.g. `[finance-reporting]` alongside the real default
  profile. Attackers enumerate every profile in that file.
- **A `.env` or `deploy.env` on a decommissioned-but-still-running host.**
  Legacy systems are attractive precisely because they're less monitored.
- **CI/CD environment variables on a disused pipeline** that no job currently
  runs.
- **Inside a decoy file** (`passwords.txt`, an old runbook) — pairs simulated
  mode with a file-based trigger so you get detection from the file even
  though the key itself is inert.
- **A stale internal wiki page or README** describing a "legacy deploy
  process".

Avoid:

- Anywhere a **secret scanner, backup job, or config-management tool** will
  read it on a schedule — you'll get a steady stream of self-inflicted alerts.
- Anywhere a **real engineer might try to use it** while debugging. A
  colleague pasting your honeytoken into a terminal at 2am is a false positive
  and an awkward conversation.
- **Public repos**, for both modes, for the scanner reasons above.

Record where you put it in the token's **placement hint** field. Months later,
when it fires, that string is the difference between "token `tok_a71f03` was
triggered" and "someone is on jump-box-03".

---

## Limitations and false positives

Be able to state these plainly — a detection engineer who can't articulate
their own false-positive sources isn't finished.

- **Your own testing.** The most common source of false alerts is you,
  verifying the token works. This is why tokens have a `disabled` status:
  mute it while you test, re-arm it afterwards.
- **Simulated mode detects file access, not credential use** (see above). It's
  a weaker signal, deliberately traded for zero AWS footprint.
- **Live mode has ingestion lag.** Minutes, via CloudTrail.
- **Geolocation of the source IP is approximate** and meaningless behind a VPN,
  Tor, or a cloud provider's NAT. Treat the country on the map as a weak hint,
  never as attribution.
- **Absence of alerts proves nothing.** A honeytoken that never fires might
  mean nobody's in your environment — or that they never found it, or found it
  and recognised it as a decoy. Honeytokens are a high-precision, low-recall
  control: when they fire you should believe them, but silence is not evidence
  of safety.
- **A sophisticated attacker may recognise it.** Deny-all IAM users and
  suspiciously convenient credential files are known techniques. This raises
  their cost and slows them down; it doesn't stop them.
