"""Alert formatting.

An alert has about three seconds of someone's attention. It has to answer, in
that order: what fired, where did you plant it, who touched it, and how sure
are we. Everything else belongs in the dashboard.
"""

from __future__ import annotations

import time
from typing import Any, Dict, List

from ..models import Token, TriggerEvent


def _when(ts: float) -> str:
    return time.strftime("%Y-%m-%d %H:%M:%S UTC", time.gmtime(ts))


def _where(event: TriggerEvent) -> str:
    bits = [b for b in (event.geo.city, event.geo.region, event.geo.country) if b]
    place = ", ".join(bits) if bits else "unknown location"
    org = " · {}".format(event.geo.org) if event.geo.org else ""
    return "{} ({}){}".format(event.source_ip or "unknown IP", place, org)


def severity_band(severity: int) -> str:
    if severity >= 80:
        return "CRITICAL"
    if severity >= 60:
        return "HIGH"
    if severity >= 40:
        return "MEDIUM"
    return "LOW"


def subject(token: Token, event: TriggerEvent) -> str:
    return "[TripWire {}] Honeytoken '{}' triggered".format(
        severity_band(event.severity), token.name
    )


def text_body(token: Token, event: TriggerEvent, dashboard_url: str = "") -> str:
    lines = [
        "A honeytoken you planted was just touched.",
        "",
        "Token:      {} ({})".format(token.name, token.type.value),
        "Planted at: {}".format(token.placement or "(not recorded)"),
        "Triggered:  {}".format(_when(event.ts)),
        "Source:     {}".format(_where(event)),
        "Client:     {}".format(event.user_agent or "(no user-agent)"),
        "Vector:     {}".format(event.vector.value),
        "Severity:   {} ({}/100, classified {})".format(
            severity_band(event.severity), event.severity, event.classification.value
        ),
        "",
        "Why we think so:",
    ]
    lines += ["  - {}".format(r) for r in event.reasons]

    evidence_lines = _evidence_lines(event)
    if evidence_lines:
        lines += ["", "Evidence:"] + ["  {}".format(line) for line in evidence_lines]

    lines += [
        "",
        "What to do now:",
        "  1. Confirm it wasn't you: was anyone testing, or was the token moved recently?",
        "  2. If not, treat the location it was planted in ({}) as compromised.".format(
            token.placement or "unknown"
        ),
        "  3. Rotate any *real* credentials that lived alongside it.",
    ]
    if dashboard_url:
        lines += ["", "Event detail: {}/events/{}".format(dashboard_url.rstrip("/"), event.event_id)]
    lines += ["", "-- TripWire. Event id {}.".format(event.event_id)]
    return "\n".join(lines)


def _evidence_lines(event: TriggerEvent) -> List[str]:
    out: List[str] = []
    ev = event.evidence or {}
    if ev.get("method") or ev.get("path"):
        out.append("{} {}".format(ev.get("method", "?"), ev.get("path", "?")))
    if ev.get("event_name"):
        out.append("CloudTrail event: {} ({})".format(ev["event_name"], ev.get("aws_region", "?")))
    if ev.get("query_type"):
        out.append("DNS query: {} {}".format(ev.get("query_type"), ev.get("query_name", "")))
    if ev.get("mail_from"):
        out.append("Mail from: {} subj: {}".format(ev["mail_from"], ev.get("subject", "")[:60]))
    headers = ev.get("headers") or {}
    if headers.get("referer"):
        out.append("Referer: {}".format(headers["referer"]))
    return out


def sms_body(token: Token, event: TriggerEvent) -> str:
    # One SMS segment where possible: 160 GSM-7 chars.
    msg = "TripWire {}: '{}' triggered {} from {}.".format(
        severity_band(event.severity), token.name[:24],
        time.strftime("%H:%M UTC", time.gmtime(event.ts)),
        event.source_ip or "unknown",
    )
    if event.geo.country:
        msg += " ({})".format(event.geo.country)
    return msg[:300]


_COLORS = {"CRITICAL": "#b3261e", "HIGH": "#e8710a", "MEDIUM": "#f2b01e", "LOW": "#7a869a"}


def slack_payload(token: Token, event: TriggerEvent, dashboard_url: str = "") -> Dict[str, Any]:
    band = severity_band(event.severity)
    fields = [
        {"type": "mrkdwn", "text": "*Token*\n{} `{}`".format(token.name, token.type.value)},
        {"type": "mrkdwn", "text": "*Planted at*\n{}".format(token.placement or "_not recorded_")},
        {"type": "mrkdwn", "text": "*Source*\n{}".format(_where(event))},
        {"type": "mrkdwn", "text": "*Client*\n`{}`".format((event.user_agent or "none")[:80])},
        {"type": "mrkdwn", "text": "*When*\n{}".format(_when(event.ts))},
        {"type": "mrkdwn", "text": "*Severity*\n{} ({}/100)".format(band, event.severity)},
    ]
    blocks: List[Dict[str, Any]] = [
        {"type": "header", "text": {"type": "plain_text",
                                    "text": "{} honeytoken triggered".format(band)}},
        {"type": "section", "fields": fields},
        {"type": "section", "text": {"type": "mrkdwn",
                                     "text": "*Why this scored {}*\n{}".format(
                                         event.severity,
                                         "\n".join("• " + r for r in event.reasons[:5]))}},
    ]
    if dashboard_url:
        blocks.append({
            "type": "actions",
            "elements": [{
                "type": "button",
                "text": {"type": "plain_text", "text": "Open in TripWire"},
                "url": "{}/events/{}".format(dashboard_url.rstrip("/"), event.event_id),
            }],
        })
    return {
        "text": subject(token, event),  # notification fallback text
        "attachments": [{"color": _COLORS.get(band, "#7a869a"), "blocks": blocks}],
    }


def webhook_payload(token: Token, event: TriggerEvent) -> Dict[str, Any]:
    return {
        "schema": "tripwire.trigger.v1",
        "event": event.to_dict(),
        "token": {
            "token_id": token.token_id,
            "name": token.name,
            "type": token.type.value,
            "placement": token.placement,
        },
        "severity_band": severity_band(event.severity),
    }
