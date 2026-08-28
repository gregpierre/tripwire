from __future__ import annotations

import time

from backend.detect.timeline import build_incidents, summarize
from backend.models import Classification, Geo, TokenType, TriggerEvent, Vector


def _event(ip, ts, token_id="tkn_1", token_type=TokenType.CANARY_URL,
           classification=Classification.SUSPECT, severity=70, client=None, geo=None):
    return TriggerEvent(
        owner_id="owner-a", token_id=token_id, token_type=token_type, vector=Vector.HTTP,
        ts=ts, source_ip=ip, classification=classification, severity=severity,
        geo=geo or Geo(), evidence={"client": {"kind": "tool", "client": client}} if client else {},
    )


def test_one_actor_touching_several_tokens_is_one_incident():
    now = time.time()
    events = [
        _event("203.0.113.9", now, "tkn_file", TokenType.DECOY_FILE),
        _event("203.0.113.9", now + 120, "tkn_aws", TokenType.AWS_KEYS, client="aws-cli"),
        _event("203.0.113.9", now + 300, "tkn_url", TokenType.CANARY_URL),
    ]
    incidents = build_incidents(events, gap_s=1800)
    assert len(incidents) == 1

    incident = incidents[0]
    assert incident.event_count == 3
    assert [t.token_type for t in incident.tokens] == ["decoy_file", "aws_keys", "canary_url"]
    assert incident.actor_ip == "203.0.113.9"
    assert "aws-cli" in incident.clients
    assert "3 tokens" in incident.narrative


def test_two_actors_are_two_incidents():
    now = time.time()
    events = [_event("203.0.113.9", now), _event("198.51.100.2", now + 10)]
    assert len(build_incidents(events, gap_s=1800)) == 2


def test_a_long_gap_splits_one_actor_into_two_incidents():
    now = time.time()
    events = [_event("203.0.113.9", now), _event("203.0.113.9", now + 7200)]
    incidents = build_incidents(events, gap_s=1800)
    assert len(incidents) == 2
    # Newest first, so the dashboard leads with what just happened.
    assert incidents[0].started_at > incidents[1].started_at


def test_benign_traffic_is_excluded_from_the_timeline_by_default():
    now = time.time()
    events = [
        _event("203.0.113.9", now),
        _event("198.51.100.5", now, classification=Classification.LINK_PREVIEW, severity=10),
        _event("198.51.100.6", now, classification=Classification.SELF_TEST, severity=0),
    ]
    assert len(build_incidents(events)) == 1
    assert len(build_incidents(events, include_benign=True)) == 3


def test_incident_ids_are_stable_across_rebuilds():
    now = time.time()
    events = [_event("203.0.113.9", now), _event("203.0.113.9", now + 60)]
    first = build_incidents(events)[0].incident_id
    assert build_incidents(list(reversed(events)))[0].incident_id == first


def test_narrative_names_the_place_when_we_have_one():
    geo = Geo(country="Netherlands", city="Amsterdam", org="AS9009 M247")
    incident = build_incidents([_event("203.0.113.9", time.time(), geo=geo)])[0]
    assert "Amsterdam" in incident.narrative and "M247" in incident.narrative


def test_summary_aggregates_for_the_dashboard():
    now = time.time()
    events = [
        _event("203.0.113.9", now, geo=Geo(country="Germany", lat=52.5, lon=13.4)),
        _event("198.51.100.5", now, classification=Classification.CRAWLER, severity=15),
    ]
    stats = summarize(events)
    assert stats["total_events"] == 2 and stats["suspect_events"] == 1
    assert stats["by_country"] == {"Germany": 1}
    assert stats["by_classification"]["crawler"] == 1
    assert stats["map_points"][0]["lat"] == 52.5
    assert stats["max_severity"] == 70


def test_empty_input_is_handled():
    assert build_incidents([]) == []
    assert summarize([])["total_events"] == 0
