#!/usr/bin/env python3
"""
Generates the frontend's mock fixtures BY CALLING THE REAL BACKEND, so the
seeded data and live responses cannot drift in shape. Only the time values and
geolocation are rewritten afterwards:

  * timestamps are spread across ~90 days so the timeline has a story;
  * geo is filled in, because the local backend runs with
    TRIPWIRE_GEOIP_PROVIDER=none and returns all-nulls. Populating it in the
    fixtures means the UI's non-null path is exercised by the mock, while the
    local backend still exercises the all-null path. Both get covered.
"""
import json, pathlib, random, re, time, urllib.error, urllib.request

BASE = "http://127.0.0.1:8000"
H = {"Authorization": "Bearer dev-token-change-me", "Content-Type": "application/json"}
OUT = pathlib.Path("/home/lovely/Projects/tripwire/mocks/data")
random.seed(20260828)

def req(method, path, body=None, headers=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(BASE + path, data=data, method=method,
                               headers={**H, **(headers or {})})
    with urllib.request.urlopen(r) as resp:
        raw = resp.read()
        return json.loads(raw) if raw else None

TOKENS = [
    ("decoy_file", "Finance share credentials", r"\\fs01\finance\IT\passwords.txt", {"format": "passwords_txt"}),
    ("aws_keys", "Break-glass AWS key", "committed to internal-tools repo, config/aws.example", {"region": "us-east-1"}),
    ("canary_url", "Wiki 'admin runbook' link", "Confluence page 4412, hidden link", {}),
    ("db_row", "prod.users honeyrow", "row 4,411 in production customers DB", {}),
    ("api_key", "Billing service API key", "stale Postman collection on the shared drive", {"prefix": "sk_live"}),
    ("honey_email", "Vendor invoices inbox", "listed on the public vendor contact page", {}),
]

GEO = [
    ("Germany", "Hesse", "Frankfurt", 50.1109, 8.6821, "AS9009", "M247 Europe SRL"),
    ("Netherlands", "North Holland", "Amsterdam", 52.3676, 4.9041, "AS60781", "LeaseWeb"),
    ("United States", "Texas", "Dallas", 32.7767, -96.7970, "AS7018", "AT&T"),
    ("Bulgaria", "Sofia-grad", "Sofia", 42.6977, 23.3219, "AS8866", "Vivacom"),
    ("Nigeria", "Lagos", "Lagos", 6.5244, 3.3792, "AS37282", "MainOne"),
    ("Singapore", None, "Singapore", 1.3521, 103.8198, "AS14061", "DigitalOcean"),
    ("Ukraine", "Kyiv", "Kyiv", 50.4501, 30.5234, "AS200000", "Hostpro"),
    ("United States", "Florida", "Orlando", 28.5383, -81.3792, "AS7922", "Comcast"),
]
UAS = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Gecko/20100101 Firefox/121.0",
    "curl/8.9.1", "python-requests/2.32.3",
    "aws-cli/2.15.30 Python/3.11.6 Linux/6.1",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.4 Safari/605.1.15",
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "sqlmap/1.8.9#stable (https://sqlmap.org)",
]

created = []
for ttype, name, placement, options in TOKENS:
    created.append(req("POST", "/api/tokens", {
        "type": ttype, "name": name, "placement": placement, "options": options,
    }))
print(f"created {len(created)} tokens")

# Trigger the http-vector tokens through the real listener so events are real.
http_tokens = [t for t in created if t["type"] in ("decoy_file", "canary_url", "api_key")]
fired = 0
for _ in range(38):
    tok = random.choice(http_tokens)
    ua = random.choice(UAS)
    ip = f"{random.choice([185,45,104,91,41,128,195,73])}.{random.randint(1,254)}.{random.randint(1,254)}.{random.randint(1,254)}"
    try:
        r = urllib.request.Request(f"{BASE}/t/{tok['trigger_key']}/vpn",
                                   headers={"User-Agent": ua, "X-Forwarded-For": ip})
        urllib.request.urlopen(r).read()
    except urllib.error.HTTPError:
        pass  # listener answers with a decoy 404 by design
    fired += 1
print(f"fired {fired} triggers")

tokens = req("GET", "/api/tokens?limit=200")["tokens"]
events = req("GET", "/api/events?limit=500")["events"]
print(f"fetched {len(tokens)} tokens, {len(events)} events")

# --- rewrite time + geo ----------------------------------------------------
now = time.time()
DAY = 86400.0
events.sort(key=lambda e: e["ts"])
# Spread across 90 days, weighted recent, with two tight bursts for a story.
spread = sorted(now - random.triangular(0, 90, 6) * DAY for _ in events)
burst = now - 1.6 * DAY
for i, e in enumerate(events):
    e["ts"] = round(spread[i], 6)
for e in events[-6:]:                      # the recent kill-chain cluster
    burst += random.uniform(40, 260)
    e["ts"] = round(burst, 6)

for e in events:
    g = random.choice(GEO)
    e["geo"] = {"country": g[0], "region": g[1], "city": g[2],
                "lat": g[3], "lon": g[4], "asn": g[5], "org": g[6]}

by_token = {}
for e in events:
    by_token.setdefault(e["token_id"], []).append(e["ts"])
for t in tokens:
    ts = by_token.get(t["token_id"], [])
    t["trigger_count"] = len(ts)
    t["last_triggered_at"] = round(max(ts), 6) if ts else None
    t["status"] = "triggered" if ts else t["status"]
    t["created_at"] = round(now - random.uniform(95, 160) * DAY, 6)
# One deliberately muted token, so the disabled state is represented.
tokens[-1]["status"] = "disabled"

events.sort(key=lambda e: e["ts"], reverse=True)

# --- sanitise --------------------------------------------------------------
# The backend's decoy generator emits PATTERN-VALID credentials on purpose: a
# decoy has to look real to fool an attacker. That is correct for something you
# plant and wrong for something you commit — a secret scanner cannot tell the
# difference, so it reports the key to the issuer, who runs their automated
# leaked-credential response. You have manufactured an incident out of
# something that was never real, and GitHub push protection blocks the push.
#
# This is NOT a one-off per provider. `fake_api_key(prefix)` takes the prefix
# from a user-supplied option (management.py advertises "sk_live / gh_pat /
# xoxb"), and decoys.py plants glpat- and AKCp8- credentials, so the set of
# shapes that can land here is open-ended. Hence a table, not a special case.
#
# Each entry rewrites the *body* of the credential while leaving the prefix
# legible, so the fixture still reads as the kind of key it is meant to be.
# src/lib/api/fixtures.test.ts enforces that this ran.
_ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"

# (regex, how to rebuild it defanged from the match).
# The lambda receives the match so a rule can keep part of the original.
_CREDENTIAL_PATTERNS = [
    # AWS access key id. Replacing the underscore is not an option here — the
    # pattern is AKIA + 16 alnum with no separator — so hyphens go inside.
    (r"AKIA[A-Z0-9]{16}", lambda m, tag: f"AKIA-{tag}"),
    # Stripe-style secret/publishable/restricted keys. Breaking `_` after the
    # environment word is enough to defeat sk_live_[A-Za-z0-9]{24,}.
    (r"\b(sk|pk|rk)_(live|test)_[0-9a-zA-Z]{24,}",
     lambda m, tag: f"{m.group(1)}-{m.group(2)}-{tag}"),
    # GitHub personal access tokens, classic and fine-grained.
    (r"\bgh[pousr]_[0-9A-Za-z]{36}", lambda m, tag: f"{m.group(0)[:3]}-{tag}"),
    (r"\bgithub_pat_[0-9A-Za-z_]{22,}", lambda m, tag: f"github-pat-{tag}"),
    # Slack bot/user/app tokens. The prefix itself has to break: the pattern is
    # xox[baprs]- followed by alnum/hyphens, which is precisely the shape of
    # the tag we substitute in, so keeping "xoxb-" would still match.
    (r"\bxox[baprs]-[0-9A-Za-z-]{10,}", lambda m, tag: f"xox-{m.group(0)[3]}-{tag}"),
    # GitLab PAT and JFrog Artifactory — both planted by decoys.py.
    (r"\bglpat-[0-9A-Za-z_-]{20,}", lambda m, tag: f"glpat-{tag}"),
    (r"\bAKCp8[0-9A-Za-z]{20,}", lambda m, tag: f"AKCp8-{tag}"),
    # Google API key.
    (r"\bAIza[0-9A-Za-z_-]{35}", lambda m, tag: f"AIza-{tag}"),
]

_seen: dict[str, str] = {}

def _defang(build):
    def replace(m):
        real = m.group(0)
        if real not in _seen:
            block = "".join(random.choice(_ALNUM) for _ in range(8))
            _seen[real] = build(m, f"{block}-DECOY{random.randint(10, 99)}")
        return _seen[real]
    return replace

def dump(obj):
    text = json.dumps(obj, indent=2)
    for pattern, build in _CREDENTIAL_PATTERNS:
        text = re.sub(pattern, _defang(build), text)
    return text + "\n"

OUT.mkdir(parents=True, exist_ok=True)
(OUT / "tokens.json").write_text(dump({"usr_demo": tokens}))
(OUT / "events.json").write_text(dump({"usr_demo": events}))
print(f"defanged {len(_seen)} pattern-valid credential(s)")
print("wrote fixtures:",
      {t["status"] for t in tokens},
      {e["classification"] for e in events})
