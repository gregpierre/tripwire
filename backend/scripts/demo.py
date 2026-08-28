#!/usr/bin/env python3
"""End-to-end demo. No AWS account, no network, no server to start.

Runs the real backend in-process against a temporary SQLite store, plants
three honeytokens, then replays four things happening to them:

  1. a colleague pasting a token URL into Slack   -> recorded, nobody paged
  2. a search crawler finding the URL             -> recorded, nobody paged
  3. an attacker opening the planted decoy file   -> paged
  4. the same attacker using the AWS key it held  -> paged, higher severity

and finishes by printing the reconstructed attack timeline.

    python3 scripts/demo.py
"""

from __future__ import annotations

import os
import sys
import tempfile
import time

sys.path.insert(0, __file__.rsplit("/scripts/", 1)[0])

os.environ.setdefault("TRIPWIRE_ENV", "dev")
os.environ.setdefault("TRIPWIRE_DEV_API_TOKEN", "demo-token")
os.environ.setdefault("TRIPWIRE_DEV_OWNER_ID", "demo")
os.environ.setdefault("TRIPWIRE_SIGNING_KEY", "demo-signing-key-not-for-real-use")
os.environ.setdefault("TRIPWIRE_LISTENER_BASE_URL", "https://cdn-assets-eu.net")
os.environ.setdefault("TRIPWIRE_CANARY_DOMAIN", "cdn-assets-eu.net")
os.environ.setdefault("TRIPWIRE_SQLITE_PATH", tempfile.mkdtemp() + "/demo.db")
os.environ.setdefault("TRIPWIRE_GEOIP_PROVIDER", "none")

from backend.alerting import dispatcher, render  # noqa: E402
from backend.models import AlertChannel, ChannelType, Geo  # noqa: E402
from backend.storage import get_store  # noqa: E402

AUTH = {"Authorization": "Bearer demo-token"}

BOLD, DIM, RED, YELLOW, GREEN, CYAN, RESET = (
    "\033[1m", "\033[2m", "\033[31m", "\033[33m", "\033[32m", "\033[36m", "\033[0m"
)


def rule(title):
    print("\n{}{}{}\n{}".format(BOLD, title, RESET, DIM + "─" * 72 + RESET))


def fake_sender(settings, channel, token, event, dashboard_url=""):
    """Stands in for Slack/SES/SNS so the demo needs no credentials."""
    band = render.severity_band(event.severity)
    color = RED if band in ("CRITICAL", "HIGH") else YELLOW
    print("\n  {}┌─ ALERT SENT via {} ─────────────────────────{}".format(color, channel.type.value, RESET))
    for line in render.text_body(token, event).splitlines()[:16]:
        print("  {}│{} {}".format(color, RESET, line))
    print("  {}└────────────────────────────────────────────────{}".format(color, RESET))


def main() -> int:
    from fastapi.testclient import TestClient

    from backend.main import create_app

    # Swap the real senders for something that prints.
    for channel_type in (ChannelType.SLACK, ChannelType.EMAIL, ChannelType.SMS, ChannelType.WEBHOOK):
        dispatcher._SENDERS[channel_type] = fake_sender

    client = TestClient(create_app("all"))
    store = get_store()
    store.put_channel(AlertChannel(
        owner_id="demo", type=ChannelType.SLACK, name="#security-alerts",
        config={"url": "https://hooks.slack.com/services/demo"},
    ))

    rule("1. Planting honeytokens")
    tokens = {}
    for spec in [
        {"type": "decoy_file", "name": "Finance share credentials",
         "placement": r"\\fs01\finance\IT\passwords.txt",
         "options": {"format": "passwords_txt"}},
        {"type": "aws_keys", "name": "Break-glass AWS key",
         "placement": "committed to internal-tools repo, config/aws.example"},
        {"type": "canary_url", "name": "Wiki 'admin runbook' link",
         "placement": "Confluence page 4412, hidden link"},
    ]:
        token = client.post("/api/tokens", headers=AUTH, json=spec).json()
        tokens[spec["type"]] = token
        print("  {}{:<28}{} {} planted at {}".format(
            GREEN, token["name"], RESET, DIM + token["type"] + RESET, token["placement"]))

    print("\n  {}The decoy file the attacker will find:{}".format(DIM, RESET))
    for line in tokens["decoy_file"]["artifacts"]["content"].splitlines()[:8]:
        print("    {}{}{}".format(DIM, line, RESET))

    file_key = store.get_token(tokens["decoy_file"]["token_id"]).trigger_key
    url_key = store.get_token(tokens["canary_url"]["token_id"]).trigger_key
    aws_key = store.get_token(tokens["aws_keys"]["token_id"]).trigger_key

    rule("2. Noise: a colleague pastes the wiki link into Slack")
    client.get("/t/" + url_key, headers={
        "User-Agent": "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
        "X-Forwarded-For": "52.90.1.4",
    })
    print("  Recorded, classified {}link_preview{} — nobody was paged.".format(CYAN, RESET))

    rule("3. Noise: a crawler indexes it")
    client.get("/t/" + url_key, headers={
        "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1)",
        "X-Forwarded-For": "66.249.66.1",
    })
    print("  Recorded, classified {}crawler{} — nobody was paged.".format(CYAN, RESET))

    rule("4. Signal: someone opens the planted passwords.txt and tries the VPN link")
    client.get("/t/{}/vpn".format(file_key), headers={
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/121.0",
        "X-Forwarded-For": "185.220.101.47",
    })

    rule("5. Signal: four minutes later, the AWS key in that file is used")
    _cloudtrail(client, aws_key)

    rule("6. Reconstructed timeline")
    _backdate(store)
    incidents = client.get("/api/incidents", headers=AUTH).json()["incidents"]
    for incident in incidents:
        print("  {}{}{}".format(BOLD, incident["narrative"], RESET))
        for touch in incident["tokens"]:
            print("    {}  {:<14} {}".format(
                time.strftime("%H:%M:%S", time.localtime(touch["first_seen"])),
                touch["token_type"], DIM + touch["token_id"] + RESET))
        print("    peak severity {}{}{}/100".format(RED, incident["max_severity"], RESET))

    stats = client.get("/api/stats", headers=AUTH).json()
    rule("7. What the dashboard shows")
    print("  {} events total, {} of them worth looking at".format(
        stats["total_events"], stats["suspect_events"]))
    print("  by classification: {}".format(stats["by_classification"]))
    print("  tokens: {}".format(stats["tokens"]))
    noise = stats["total_events"] - stats["suspect_events"]
    print("\n  {}{} of {} events were noise, and none of them woke anyone up.{}".format(
        DIM, noise, stats["total_events"], RESET))
    return 0


def _cloudtrail(client, access_key_id):
    """Replay what the CloudTrail forwarder would post when the key is used."""
    import json

    from backend.security import SIGNATURE_HEADER, derive_secret, sign
    from backend.config import get_settings

    body = json.dumps({"Records": [{
        "eventName": "GetCallerIdentity",
        "eventSource": "sts.amazonaws.com",
        "awsRegion": "us-east-1",
        "errorCode": "AccessDenied",
        "sourceIPAddress": "185.220.101.47",
        "userAgent": "aws-cli/2.15.30 Python/3.11.6 Linux/6.1",
        "userIdentity": {"type": "IAMUser", "accessKeyId": access_key_id},
    }]}).encode()
    secret = derive_secret(get_settings().signing_key, "cloudtrail")
    client.post("/ingest/cloudtrail", content=body,
                headers={SIGNATURE_HEADER: sign(secret, body)})


def _backdate(store):
    """Spread the demo's events over a realistic few minutes so the timeline
    shows an attack unfolding rather than six events in the same second."""
    events = store.list_events("demo")
    base = time.time() - 900
    # Slack unfurl, then Googlebot, then the attacker — with the four minutes
    # between opening the file and using the key that the script narrates.
    offsets = [0, 45, 600, 840]
    for index, event in enumerate(reversed(events)):
        event.ts = base + offsets[min(index, len(offsets) - 1)]
        if event.source_ip == "185.220.101.47":
            event.geo = Geo(country="Netherlands", city="Rotterdam",
                            asn="AS9009", org="AS9009 M247 Europe SRL")
        store.put_event(event)


if __name__ == "__main__":
    raise SystemExit(main())
