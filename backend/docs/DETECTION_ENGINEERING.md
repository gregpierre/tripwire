# Detection engineering notes

Why honeytokens work, where they don't, and what this backend does about the
gap between the two. This is the document to read before the code.

## The premise

Most detection is a classification problem: you see an event and have to
decide whether it was malicious. That is hard, and it is why SIEM rules
generate the alert volume they do.

A honeytoken sidesteps the classification problem by construction. It is an
artefact that **no legitimate process has any reason to touch**: a credential
nobody uses, a file nobody opens, a database row belonging to nobody. There is
no benign path to it. So the detection rule is not "does this look
suspicious", it is "did anything at all happen", and the precision comes from
where you put the thing rather than from how clever your rule is.

That gives honeytokens a property almost nothing else in detection has: a
false positive rate that is near zero **and** knowable in advance, because you
control the denominator.

The cost is recall. A honeytoken only fires if an attacker walks into it. It
tells you nothing about the attacks that missed it, and it will never give you
coverage in the way EDR or network monitoring does. It is a tripwire, not a
fence — the name is the honest description.

## Where the false positives actually come from

"Near zero" is not zero, and every false positive here comes from automation
touching the bait on a human's behalf rather than from an attacker:

| Source | What it looks like | Handled by |
|---|---|---|
| Chat link unfurling | Someone pastes a token URL into Slack to show a colleague. Slack fetches it before the message renders. | `Classification.LINK_PREVIEW` — the single most common cause |
| Mail security scanners | Outlook SafeLinks, Proofpoint, Mimecast pre-fetch every URL in an email | `LINK_PREVIEW` |
| Search and AI crawlers | The bait ends up somewhere reachable and gets indexed | `Classification.CRAWLER` |
| Internet-wide scanners | Censys, Shodan, opportunistic `.env` sprays | `Classification.SCANNER` |
| Backup and DLP tooling | Reads the decoy file as part of a sweep | Open-time beacons only; use-time tokens are immune |
| **You** | Testing your own token, or a colleague who was told about it | `Classification.SELF_TEST` via per-token ignore CIDRs |

The design consequence: **nothing is dropped, everything is labelled**. Every
trigger is stored with its classification, a severity score, and the list of
reasons behind that score, and only unattributed events page anybody. A
detection tool that cries wolf gets muted, and a muted tool has a recall of
zero regardless of how good its detection is.

See `backend/detect/classify.py`. The scoring is deliberately simple and
readable — it is a weighted checklist, not a model, because an analyst at 3am
needs to be able to disagree with it.

## Open-time versus use-time beacons

The decoy file types split into two mechanisms, and the difference matters
more than the file format does:

**Open-time** — HTML/SVG with a remote image reference, or a 1x1 web bug in a
document. Fires the moment the file is *rendered*. Fast, but a file can be
read by a backup agent, a search indexer or an antivirus scanner, so a hit is
suggestive rather than conclusive.

**Use-time** — the credential inside the file points at the listener: the
`server:` in a kubeconfig, the host in `.git-credentials`, the "VPN portal"
URL in a passwords file. Nothing fires when the file is read. It fires when
someone *acts on what they found*.

Use-time beacons are slower and can be missed entirely, but a hit is a much
stronger claim. Reading a file can be an accident or an automated sweep;
authenticating with the credentials inside it cannot. The severity scoring
reflects this — credential-shaped tokens score higher than URL-shaped ones,
and a CloudTrail vector scores higher still.

## The AWS key problem

This is the part most honeytoken write-ups get wrong, so it is worth being
precise.

A *made-up* `AKIA...` string is not detectable. AWS rejects an unknown access
key id at the global authentication layer with `InvalidClientTokenId`, before
the request is associated with any account. There is no account, so there is
no CloudTrail, so there is no event. A fake key that merely looks real is bait
with no tripwire behind it.

To detect use, the key must be a **real credential in an account you control**,
belonging to a principal that can do nothing. Then the request authenticates
successfully, gets logged in that account's CloudTrail, and fails at the
authorization step.

So TripWire has two modes:

* `TRIPWIRE_AWS_TOKEN_MODE=simulated` — generates a correctly-shaped string.
  Useful for demos and for testing the pipeline. **Will never fire.** The
  deploy hint on the token says so in as many words.
* `TRIPWIRE_AWS_TOKEN_MODE=live` — provisions a real IAM user under
  `/tripwire-canary/` with a deny-all permissions boundary and one access key.
  Every use is authenticated, logged and denied.

`docs/CLOUDTRAIL.md` covers the deployment; `backend/tokens/aws_canary.py` has
the provisioning, and `infra/terraform/iam_canary.tf` has the constrained IAM
policy that makes handing `iam:CreateUser` to a web application defensible.

## Format fidelity is a security property

An attacker's tooling filters before a human ever looks. `trufflehog` and
`gitleaks` match `AKIA[0-9A-Z]{16}`; a key that doesn't match is discarded
silently. The same goes for a `.env` that doesn't parse or a kubeconfig whose
schema is wrong.

So the generators care about format down to the alphabet: AWS key ids use
base32 minus `0189`, secrets are 40 characters of base64 alphabet, bcrypt
hashes have the right `$2b$12$` prefix and length. There is a test
(`test_aws_key_matches_real_format`) that fails the build if that drifts, with
a comment explaining why it exists.

Naming matters for the same reason. A canary domain called
`canarytokens-something.com` announces itself to anyone who looks twice. The
Terraform variable for it has a comment saying so, because the temptation to
name it descriptively is strong and the cost is the whole detection.

## Attribution, and being honest about it

Incidents are clustered by source IP with a 30-minute gap cut
(`backend/detect/timeline.py`). This is web-analytics sessionisation, and it
inherits the same weakness: an attacker behind rotating egress — Tor, a
residential proxy pool, a large cloud NAT — becomes several incidents that
look like several actors.

We do not try to defeat that. Fingerprinting across IPs would mean storing far
more about every visitor, most of whom are innocent, and would still lose to
anyone competent. The dashboard shows the grouping for what it is: a helpful
default, not a claim about identity.

Similarly, the source IP on a DNS token is the *resolver*, not the attacker.
That is a fundamental property of DNS, so `ingest/dns` marks the event with
`source_is_resolver: true` rather than putting a misleading pin on the map.

## What this does not detect

Stated plainly, because a detection tool that oversells itself is worse than
none:

* An attacker who never touches a token. Placement is everything, and
  placement is the user's job — which is why "where did you plant this" is a
  first-class field on every token and appears at the top of every alert.
* An attacker who recognises the bait. A token planted carelessly (a
  `passwords.txt` in an otherwise-empty directory, dated today) reads as bait.
* Exfiltration without use. If a database dump is stolen and never touched,
  the honey row never fires.
* Egress-blocked environments, for HTTP tokens. This is why DNS tokens exist.
* Anything about *scope*. A token tells you something was breached, not how
  far it got. It is the start of an investigation.

## Further reading

* Thinkst Canary's papers on canarytokens — the origin of most of this
  technique in its modern form.
* MITRE ATT&CK: honeytokens map to detection of T1552 (Unsecured Credentials)
  and T1078 (Valid Accounts).
* NIST SP 800-53 SI-4 for the compliance framing, if the audience needs it.
