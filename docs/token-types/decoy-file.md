# Honeytoken type: decoy file

A file that looks worth stealing — `passwords.txt`, an SSH private key, a
customer export — placed where an attacker rummaging through a filesystem or
share will find it. Nobody has a legitimate reason to open it, so opening it
is the signal.

This is the most *general-purpose* honeytoken type and usually the first one
worth deploying. It doesn't require cloud infrastructure, database
privileges, or an API to host. It's a file. You put it somewhere.

---

## What it detects

**Discovery and rummaging** — the phase after an attacker gets a foothold and
starts looking around, before they know what's valuable. That phase is noisy
and hard for them to skip, which is what makes this token effective.

It catches:

- An attacker enumerating a file share or a compromised host
- Ransomware and infostealers, which crawl filesystems indiscriminately
- An insider browsing places they shouldn't
- A misconfigured share being indexed by something that shouldn't reach it

It does **not** catch someone who copies the whole directory without opening
anything — see limitations.

---

## How detection actually works

The file has to phone home when it's opened, and *how* depends on the format.
Ranked by reliability:

1. **A canary URL inside the file.** A document format that fetches a remote
   resource on open — a Word document with a remote template or image, a PDF
   with a remote resource — hits a URL the moment it's rendered. This is what
   makes Office-format decoys strong: opening the file *is* the network
   request.
2. **A credential inside the file.** A `passwords.txt` or `credentials` file
   containing an AWS honeytoken key (see `aws-access-key.md`) fires when
   someone *uses* what they found. This chains two token types and gives you
   a second, later signal.
3. **Filesystem auditing.** OS-level audit rules on the specific file
   (Windows SACL, Linux auditd). Precise and fast, but it's infrastructure
   you have to run, and it produces the alert locally rather than to
   TripWire.

TripWire generates the file content; the beacon mechanism is a deployment
choice. The three templates it ships are shaped for different bait:

| Template | Bait | Natural beacon |
|---|---|---|
| `passwords` | Credential reuse | Embedded honeytoken credential |
| `ssh-keys` | Lateral movement | Embedded key; auditing |
| `customer-export` | Data theft / PII | Canary URL if converted to a document format; auditing |

> **Note on the generated content:** these are plausible-looking but
> deliberately non-functional. The SSH key block has the right header and
> footer around random base64 — it reads as a key to a human skimming a
> directory, but it will not parse as one, so it can't be mistaken for a real
> key that leaked. Same principle as the AWS key type: convincing to the
> target, obviously synthetic to machinery.

---

## How to plant it

Placement is nearly the whole game here. A decoy file's value is entirely a
function of *where* it sits.

**Name it like the real thing.** `passwords.txt`, `id_rsa`,
`prod_db_backup.sql`, `2026_compensation_bands.xlsx`. Not `decoy.txt`, not
`honeytoken_do_not_open.txt` — that last one is a real mistake people make,
and it's self-defeating twice over: it warns the attacker and invites curious
colleagues.

**Put it where value would plausibly live.** An attacker who finds
`passwords.txt` in `C:\Users\Public\` is suspicious. One who finds it in
`\\fileserver01\ops-share\admin\` alongside genuine runbooks is not.

**Match the neighbourhood.** File timestamps, ownership, and size should look
like the files around it. A file created today in a directory otherwise
untouched since 2023 stands out.

**Make it findable but not prominent.** It should turn up in a directory
listing or a search for "password", but it shouldn't be the first thing in
the folder.

### Placements that work

- **A file share's admin or ops directory**, alongside real runbooks — the
  highest-yield placement for catching lateral movement.
- **A developer or jump-box home directory** — `~/.ssh/`, `~/backups/`.
- **A SharePoint/Drive folder marked "Confidential"** — the label is bait in
  itself.
- **A decommissioned-but-still-mounted share** — attractive precisely because
  it's less monitored, and legitimate users have stopped going there, which
  makes any access anomalous.
- **A backup or archive directory** that nothing automated indexes.

### Placements to avoid

- **Anywhere a backup agent, antivirus scanner, search indexer, or DLP tool
  reads on a schedule.** This is the single biggest source of false positives
  for this token type. A file share that gets crawled nightly will trigger
  your decoy nightly.
- **Cloud-synced folders** (Drive, Dropbox, OneDrive) — sync clients open and
  read files to index them.
- **Anywhere a colleague might reasonably open it.** A file called
  `passwords.txt` in a shared team folder *will* eventually be opened by
  someone who works there.
- **A public repo.** Same reasoning as the AWS key type — if the decoy
  contains a credential-shaped string, scanners will find it.

Record the exact path in the token's **placement hint**. Months later, an
alert saying "someone opened the file" is far less useful than one you can
immediately resolve to "someone is on fileserver01".

---

## Limitations and false positives

- **Automated scanners are the dominant false positive.** Backup jobs,
  antivirus, DLP, and search indexers all read files. Deploy, then watch for
  a week before trusting the signal — if it fires on a schedule, something
  automated found it, and you should move it.
- **Copying is not opening.** An attacker who `tar`s a directory and
  exfiltrates it wholesale never opens the file, so a canary-URL beacon never
  fires. You may get a much later signal if they eventually open it or use an
  embedded credential — or you may get nothing at all.
- **Air-gapped opening.** A file opened on a machine with no internet access
  cannot phone home. The beacon fires if and when that machine reconnects, or
  never.
- **Office macro and remote-content warnings.** Modern Office blocks remote
  content by default and shows a prompt. A cautious target clicks "no" and
  your beacon doesn't fire. This has meaningfully weakened document-based
  canaries over the last few years and is worth knowing rather than
  discovering later.
- **A knowledgeable attacker may recognise it.** Decoy files are a
  well-documented technique. A careful operator inspects a suspicious file's
  contents offline before opening it. This raises their cost; it doesn't stop
  them.

**And your own testing.** Confirming the decoy works will trigger it. That's
what `disabled` status exists for — mute it while testing, re-arm it after.
