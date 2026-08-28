# Honeytoken type: database row

A fake record — a customer, an admin user, a payment contact — inserted into a
real production table. No application code references it, so nothing
legitimate should ever read it. A query that returns it is a query nobody
authorised.

This is the honeytoken for the attacker who is already *inside*. Someone with
a foothold and database access looks like a normal client to every network
control you own; what gives them away is *which rows they ask for*. An
application queries by id, tenant, or index. An attacker runs
`SELECT * FROM customers` — and takes the honeyrow with everything else.

---

## What it detects

**Bulk reads and unscoped queries**, mainly. That is precisely the behaviour
that separates exfiltration from normal use, and it's why this token type
punches above its weight:

| Behaviour | Reads the honeyrow? |
|---|---|
| App fetching one customer by id | No |
| App paginating with a `WHERE` clause | Almost never |
| Analyst running an ad-hoc `SELECT *` | **Yes** |
| Attacker dumping the table | **Yes** |
| `sqlmap` walking the schema | **Yes** |
| A stolen backup being restored and browsed | **Yes** |

The middle row is the honest catch: a legitimate analyst doing legitimate
exploratory work will trip this. See "false positives" below — that isn't a
flaw to hide, it's a thing to plan for.

---

## How detection actually works

TripWire doesn't watch your database. It can't — that would mean granting a
third party read access to production, which is a far worse idea than the
problem it solves.

Instead the *row itself* carries the beacon. Realistic options, in rough
order of how commonly they're used:

1. **A unique email address on a domain you control.** The fake contact's
   address routes to a mailbox that exists only to catch mail. Anyone who
   harvests the table and later mails the list identifies themselves. Slow,
   but it survives being copied into a completely different system.
2. **A unique, greppable identifier.** An account reference like
   `NGH-88214` that appears nowhere else. If it turns up in a paste site, a
   breach dump, or a support ticket, you know which table it escaped from
   and roughly when.
3. **Database-side auditing.** A trigger or audit policy on the table that
   fires when that specific primary key is read. This gives you the fastest
   and most precise signal, but it requires database privileges and adds
   load, so it's the heaviest option.

Person A's backend implements the alerting endpoint; which of these
mechanisms feeds it is a deployment decision, not a TripWire one. The
important design point is that the token is inert data — it does nothing on
its own, and planting it cannot break your application.

---

## How to plant it

The row has to survive contact with a real system, which is a stricter
requirement than it sounds:

**Make it schema-valid.** It must satisfy every constraint, foreign key, and
`NOT NULL` on the table. A honeyrow that breaks a nightly job is worse than
no honeyrow — you'll be asked to remove it, and you'll deserve it.

**Make it unreferenced.** No foreign keys pointing *at* it from other tables,
no membership in any group the app iterates. If the application can reach it,
the application will eventually read it and you'll get a false alarm at 3am.

**Make it plausible but junior.** An attacker skimming a dump should see a
row worth taking, not a row worth questioning:
- Real-looking name and email, on a domain you control
- Sensible timestamps — a `created_at` consistent with its neighbours, not
  the day you planted it
- Values in the same style as surrounding rows (if every other phone number
  is `+1-555-…`, don't use a European format)

**Bury it.** Not row 1, not the highest id, not alphabetically first.
Somewhere in the middle of the table where a `LIMIT 10` won't surface it but
a full dump will.

**Consider an admin-flavoured variant.** A fake row with `role: admin` and
`last_login: never` is bait for a different behaviour — an attacker hunting
for privileged accounts to target, rather than bulk-dumping. The seeded
`prod.users honeyrow` in this repo's demo data is that shape.

### Placements that work

- **A production customer/contact table** — the classic; catches table dumps.
- **A users table, as a fake privileged account** — catches privilege hunting.
- **A payments or billing table** — high-value bait, and these tables are
  often less well monitored than the ones holding passwords.
- **A read replica or reporting database** — frequently forgotten in access
  reviews and a genuinely common weak point.

### Placements to avoid

- **Any table an ETL, analytics sync, or search indexer walks in full.** It
  will read your honeyrow on a schedule forever.
- **Tables with cascading deletes or cleanup jobs** that might quietly remove
  it — a honeytoken that silently vanished is worse than none, because you
  now believe you have coverage you don't.
- **Staging or seed data** that gets reset on deploy.

Record where you put it in the token's **placement hint**. "Row 4,411 in the
production customers DB — never referenced by app code" is what turns a
future alert into an actionable one.

---

## Limitations and false positives

- **Legitimate analysts.** Ad-hoc `SELECT *` by a data analyst, a support
  engineer debugging, or a migration script will read the row. This is the
  most common false positive for this token type by a wide margin. Mitigate
  by knowing who has query access and correlating the source, not by
  assuming every hit is hostile.
- **Backups and replicas.** A backup job that reads the whole table doesn't
  usually trigger an email-based beacon (nothing mails the address), but it
  *does* trigger row-level auditing. Know which mechanism you deployed.
- **Email beacons are slow and lossy.** They fire when someone *uses* the
  harvested data, which might be weeks later, or never. Absence of a beacon
  is not absence of a breach.
- **A careful attacker may never touch it.** Someone who queries precisely,
  by id, for specific targets can dump a lot of value without ever reading
  the honeyrow. This token catches indiscriminate access well and targeted
  access poorly.
- **It cannot tell you *what else* was taken.** It tells you the table was
  read broadly. Scoping the actual breach is a separate investigation.

**Your own testing counts too.** Verifying the token works will trigger it —
which is exactly what the `disabled` status is for. Mute it while you test,
re-arm it after.
