from __future__ import annotations

import json

import pytest

from backend.alerting import dispatcher, render, senders
from backend.detect.events import record_trigger
from backend.models import AlertChannel, ChannelType, TokenType, Vector
from backend.security import sign, verify
from backend.tokens.generators import generate
from tests.conftest import OWNER, RecordingChannel


@pytest.fixture
def wired(store, settings, monkeypatch):
    """A token, two channels, and senders replaced by recorders."""
    token = generate(settings, OWNER, TokenType.CANARY_URL, "wiki bait")
    store.put_token(token)
    for name in ("soc-slack", "oncall-email"):
        store.put_channel(AlertChannel(
            owner_id=OWNER,
            type=ChannelType.SLACK if "slack" in name else ChannelType.EMAIL,
            name=name,
            config={"url": "https://hooks.slack.com/services/x"} if "slack" in name
            else {"address": "soc@example.com"},
        ))
    slack, email = RecordingChannel(), RecordingChannel()
    monkeypatch.setitem(dispatcher._SENDERS, ChannelType.SLACK, slack)
    monkeypatch.setitem(dispatcher._SENDERS, ChannelType.EMAIL, email)
    return token, slack, email


def _fire(store, settings, token, ip="203.0.113.9", ua="curl/8.4.0"):
    return record_trigger(store, settings, token, Vector.HTTP, source_ip=ip, user_agent=ua)


def test_alert_fans_out_to_every_channel(wired, store, settings):
    token, slack, email = wired
    event = _fire(store, settings, token)
    result = dispatcher.deliver_event(store, settings, token, event)

    assert len(result["sent"]) == 2 and not result["failed"]
    assert len(slack.sent) == 1 and len(email.sent) == 1
    assert store.list_events(OWNER)[0].alerted is True


def test_one_dead_channel_does_not_block_the_others(wired, store, settings):
    token, slack, email = wired
    slack.fail_times = 99  # exhausts every retry
    event = _fire(store, settings, token)
    result = dispatcher.deliver_event(store, settings, token, event, sleep=lambda s: None)

    assert len(email.sent) == 1
    assert len(result["sent"]) == 1 and len(result["failed"]) == 1
    # The failure is recorded on the channel so the dashboard can show it.
    failed = [c for c in store.list_channels(OWNER) if c.last_error]
    assert failed and "simulated" in failed[0].last_error


def test_transient_failures_are_retried(wired, store, settings):
    token, slack, email = wired
    slack.fail_times = 2  # fails twice, succeeds on the third attempt
    event = _fire(store, settings, token)
    result = dispatcher.deliver_event(store, settings, token, event, sleep=lambda s: None)
    assert len(slack.sent) == 1 and len(result["sent"]) == 2


def test_repeat_triggers_from_one_source_are_collapsed(wired, store, settings):
    token, slack, _ = wired
    for _ in range(5):
        event = _fire(store, settings, token)
        dispatcher.deliver_event(store, settings, token, event)
    # One page for a loop over the same bait, not five.
    assert len(slack.sent) == 1
    suppressed = [e for e in store.list_events(OWNER) if e.suppression_reason]
    assert len(suppressed) == 4
    assert "cooldown" in suppressed[0].suppression_reason


def test_a_new_source_ip_pages_immediately(wired, store, settings):
    token, slack, _ = wired
    dispatcher.deliver_event(store, settings, token, _fire(store, settings, token, ip="203.0.113.1"))
    dispatcher.deliver_event(store, settings, token, _fire(store, settings, token, ip="198.51.100.2"))
    # A second actor touching the same token is new information, not a repeat.
    assert len(slack.sent) == 2


def test_the_same_event_is_never_delivered_twice(wired, store, settings):
    token, slack, _ = wired
    event = _fire(store, settings, token)
    dispatcher.deliver_event(store, settings, token, event)
    result = dispatcher.deliver_event(store, settings, token, event)
    assert len(slack.sent) == 1
    assert "duplicate" in result["skipped"]


def test_low_severity_events_never_page(wired, store, settings):
    token, slack, email = wired
    event = _fire(store, settings, token, ua="Slackbot-LinkExpanding 1.0")
    result = dispatcher.deliver_event(store, settings, token, event)
    assert not slack.sent and not email.sent
    assert "link_preview" in result["skipped"]


def test_missing_channels_is_reported_not_crashed(store, settings):
    token = generate(settings, OWNER, TokenType.CANARY_URL, "no channels")
    store.put_token(token)
    event = _fire(store, settings, token)
    result = dispatcher.deliver_event(store, settings, token, event)
    assert "no alert channels" in result["skipped"]


def test_test_alert_bypasses_every_gate(wired, store, settings):
    token, slack, _ = wired
    dispatcher.deliver_event(store, settings, token, _fire(store, settings, token))
    before = len(store.list_events(OWNER))

    result = dispatcher.send_test_alert(store, settings, token)
    assert len(result["sent"]) == 2          # cooldown does not swallow a test
    assert len(store.list_events(OWNER)) == before  # and it stores nothing


# --- rendering ------------------------------------------------------------

def test_alert_text_answers_the_questions_that_matter(store, settings):
    token = generate(settings, OWNER, TokenType.DECOY_FILE, "finance share",
                     placement="\\\\fs01\\finance", options={"format": "passwords_txt"})
    store.put_token(token)
    event = _fire(store, settings, token)

    body = render.text_body(token, event, "https://dash.example.com")
    for expected in ["finance share", "fs01", "203.0.113.9", "curl/8.4.0", "Severity"]:
        assert expected in body
    assert render.severity_band(event.severity) in render.subject(token, event)

    payload = render.slack_payload(token, event, "https://dash.example.com")
    assert payload["text"]  # notification fallback, required by Slack
    assert json.dumps(payload).count("finance share") >= 1
    assert len(render.sms_body(token, event)) <= 300


# --- webhook signing ------------------------------------------------------

def test_outbound_webhooks_are_signed(store, settings, monkeypatch):
    token = generate(settings, OWNER, TokenType.CANARY_URL, "url")
    store.put_token(token)
    event = _fire(store, settings, token)
    channel = AlertChannel(owner_id=OWNER, type=ChannelType.WEBHOOK, name="siem",
                           config={"url": "https://siem.example.com/hook", "secret": "shhh"})
    captured = {}

    class FakeResponse:
        status_code = 200

    def fake_post(url, data=None, headers=None, timeout=None, **kw):
        captured.update(url=url, data=data, headers=headers)
        return FakeResponse()

    monkeypatch.setattr("requests.post", fake_post)
    senders.send_webhook(settings, channel, token, event)

    ok, reason = verify("shhh", captured["data"], captured["headers"]["X-TripWire-Signature"])
    assert ok, reason
    assert not verify("wrong-secret", captured["data"],
                      captured["headers"]["X-TripWire-Signature"])[0]
    assert json.loads(captured["data"])["schema"] == "tripwire.trigger.v1"


def test_signature_helper_rejects_tampering():
    body = b'{"a":1}'
    header = sign("secret", body)
    assert verify("secret", body, header)[0]
    assert not verify("secret", b'{"a":2}', header)[0]
    assert not verify("secret", body, None)[0]
    assert not verify("secret", body, "garbage")[0]
