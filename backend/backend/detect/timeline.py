"""Attack timeline reconstruction.

A single trigger tells you "something happened". What an analyst actually
needs is the shape of it: one actor, over this window, touched these tokens in
this order. That grouping is what turns a list of rows into "someone pulled
the file share creds at 02:14 and was authenticating to the fake VPN portal
four minutes later".

Clustering is by actor (source IP, falling back to ASN when the IP rotates)
with a gap-based session cut, which is the same shape as web-analytics
sessionisation and is honest about its limits: an attacker behind rotating
egress IPs will show up as several incidents. That is called out on the
dashboard rather than papered over.
"""

from __future__ import annotations

import hashlib
from dataclasses import asdict, dataclass, field
from typing import Any, Dict, List, Optional

from ..models import Classification, TriggerEvent


@dataclass
class TokenTouch:
    token_id: str
    token_type: str
    first_seen: float
    last_seen: float
    count: int


@dataclass
class Incident:
    incident_id: str
    owner_id: str
    actor_ip: Optional[str]
    actor_org: Optional[str]
    actor_geo: Dict[str, Any]
    started_at: float
    ended_at: float
    event_count: int
    max_severity: int
    classification: str
    clients: List[str]
    tokens: List[TokenTouch]
    narrative: str

    def to_dict(self) -> Dict[str, Any]:
        d = asdict(self)
        return d


def _actor_key(event: TriggerEvent) -> str:
    if event.source_ip:
        return "ip:" + event.source_ip
    if event.geo.asn:
        return "asn:" + event.geo.asn
    return "unknown"


def build_incidents(
    events: List[TriggerEvent],
    gap_s: int = 1800,
    include_benign: bool = False,
) -> List[Incident]:
    """Group events into incidents, newest incident first.

    `include_benign=False` (the default) drops self-tests and attributed bots
    so the timeline shows the attack, not the background noise. The raw event
    feed still has everything.
    """
    if not include_benign:
        events = [
            e for e in events
            if e.classification in (Classification.SUSPECT, Classification.SCANNER)
        ]
    if not events:
        return []

    buckets: Dict[str, List[TriggerEvent]] = {}
    for event in events:
        buckets.setdefault(_actor_key(event), []).append(event)

    incidents: List[Incident] = []
    for key, group in buckets.items():
        group.sort(key=lambda e: e.ts)
        run: List[TriggerEvent] = [group[0]]
        for event in group[1:]:
            if event.ts - run[-1].ts > gap_s:
                incidents.append(_build(key, run))
                run = [event]
            else:
                run.append(event)
        incidents.append(_build(key, run))

    incidents.sort(key=lambda i: i.started_at, reverse=True)
    return incidents


def _build(actor_key: str, run: List[TriggerEvent]) -> Incident:
    first, last = run[0], run[-1]
    touches: Dict[str, TokenTouch] = {}
    for event in run:
        touch = touches.get(event.token_id)
        if touch is None:
            touches[event.token_id] = TokenTouch(
                token_id=event.token_id, token_type=event.token_type.value,
                first_seen=event.ts, last_seen=event.ts, count=1,
            )
        else:
            touch.last_seen = event.ts
            touch.count += 1

    clients: List[str] = []
    for event in run:
        client = (event.evidence.get("client") or {}).get("client") or (
            (event.evidence.get("client") or {}).get("kind")
        )
        if client and client not in clients:
            clients.append(client)

    ordered = sorted(touches.values(), key=lambda t: t.first_seen)
    incident_id = "inc_" + hashlib.sha256(
        "{}|{}|{}".format(actor_key, first.ts, first.owner_id).encode()
    ).hexdigest()[:16]

    return Incident(
        incident_id=incident_id,
        owner_id=first.owner_id,
        actor_ip=first.source_ip,
        actor_org=first.geo.org,
        actor_geo=first.geo.to_dict(),
        started_at=first.ts,
        ended_at=last.ts,
        event_count=len(run),
        max_severity=max(e.severity for e in run),
        classification=max(run, key=lambda e: e.severity).classification.value,
        clients=clients,
        tokens=ordered,
        narrative=_narrate(run, ordered, clients),
    )


def _narrate(run: List[TriggerEvent], touches: List[TokenTouch], clients: List[str]) -> str:
    """One plain-English sentence per incident. This is what goes in the Slack
    message and at the top of the incident view."""
    first = run[0]
    where = first.geo.city or first.geo.country
    origin = first.source_ip or "an unknown source"
    if where:
        origin += " ({})".format(where)
    if first.geo.org:
        origin += ", {}".format(first.geo.org)

    span = run[-1].ts - first.ts
    if len(touches) == 1:
        what = "the {} token".format(touches[0].token_type)
    else:
        what = "{} tokens ({})".format(
            len(touches), " then ".join(t.token_type for t in touches[:4])
        )

    how = " using {}".format(", ".join(clients)) if clients else ""
    when = " over {}".format(_duration(span)) if span >= 60 else ""

    return "{} triggered {}{}{} — {} event{} total.".format(
        origin, what, how, when, len(run), "s" if len(run) != 1 else ""
    )


def _duration(seconds: float) -> str:
    if seconds < 3600:
        return "{:.0f} minutes".format(seconds / 60)
    if seconds < 86400:
        return "{:.1f} hours".format(seconds / 3600)
    return "{:.1f} days".format(seconds / 86400)


def summarize(events: List[TriggerEvent]) -> Dict[str, Any]:
    """Aggregates for the dashboard's charts and map."""
    by_day: Dict[str, int] = {}
    by_country: Dict[str, int] = {}
    by_class: Dict[str, int] = {}
    by_type: Dict[str, int] = {}
    points: List[Dict[str, Any]] = []
    import time as _time

    for event in events:
        day = _time.strftime("%Y-%m-%d", _time.gmtime(event.ts))
        by_day[day] = by_day.get(day, 0) + 1
        by_class[event.classification.value] = by_class.get(event.classification.value, 0) + 1
        by_type[event.token_type.value] = by_type.get(event.token_type.value, 0) + 1
        if event.geo.country:
            by_country[event.geo.country] = by_country.get(event.geo.country, 0) + 1
        if event.geo.lat is not None and event.geo.lon is not None:
            points.append({
                "lat": event.geo.lat, "lon": event.geo.lon,
                "ip": event.source_ip, "ts": event.ts,
                "severity": event.severity, "classification": event.classification.value,
            })

    suspect = [e for e in events if e.classification == Classification.SUSPECT]
    return {
        "total_events": len(events),
        "suspect_events": len(suspect),
        "max_severity": max([e.severity for e in events], default=0),
        "by_day": dict(sorted(by_day.items())),
        "by_country": dict(sorted(by_country.items(), key=lambda kv: -kv[1])),
        "by_classification": by_class,
        "by_token_type": by_type,
        "map_points": points,
    }
