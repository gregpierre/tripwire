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
# The backend's decoy generator emits PATTERN-VALID AWS keys on purpose: a
# decoy has to look real to fool an attacker. That is correct for something
# you plant, and wrong for something you commit — GitHub secret scanning
# reports such a key to AWS, which runs its automated leaked-credential
# response. Hyphens break the AKIA+16 pattern while keeping it readable as an
# AWS key. src/lib/api/fixtures.test.ts enforces this.
_ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
_seen: dict[str, str] = {}

def _defang(m):
    real = m.group(0)
    if real not in _seen:
        block = "".join(random.choice(_ALNUM) for _ in range(8))
        _seen[real] = f"AKIA-{block}-DECOY{random.randint(10, 99)}"
    return _seen[real]

def dump(obj):
    return re.sub(r"AKIA[A-Z0-9]{16}", _defang, json.dumps(obj, indent=2)) + "\n"

OUT.mkdir(parents=True, exist_ok=True)
(OUT / "tokens.json").write_text(dump({"usr_demo": tokens}))
(OUT / "events.json").write_text(dump({"usr_demo": events}))
print(f"defanged {len(_seen)} pattern-valid AWS keys")
print("wrote fixtures:",
      {t["status"] for t in tokens},
      {e["classification"] for e in events})
