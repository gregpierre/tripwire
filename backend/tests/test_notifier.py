"""The listener -> SQS -> notifier path.

Worth testing on its own because it is the piece that lets the internet-facing
Lambda run with no permission to send mail or SMS.
"""

from __future__ import annotations

import json

import pytest

from backend import notifier_handler
from backend.alerting import dispatcher, queue
from backend.models import AlertChannel, ChannelType, TokenType
from backend.tokens.generators import generate
from tests.conftest import AUTH, OWNER, RecordingChannel


class FakeSQS:
    def __init__(self):
        self.messages = []

    def send_message(self, QueueUrl, MessageBody, **kw):
        self.messages.append(json.loads(MessageBody))
        return {"MessageId": "m1"}


@pytest.fixture
def sqs(monkeypatch, settings):
    fake = FakeSQS()
    monkeypatch.setattr(settings, "alert_queue_url", "https://sqs.example/q")
    monkeypatch.setattr(queue, "_sqs", lambda s: fake)
    return fake


def test_listener_queues_instead_of_sending(client, store, settings, sqs, monkeypatch):
    recorder = RecordingChannel()
    monkeypatch.setitem(dispatcher._SENDERS, ChannelType.SLACK, recorder)
    store.put_channel(AlertChannel(owner_id=OWNER, type=ChannelType.SLACK, name="soc",
                                   config={"url": "https://hooks.slack.com/services/x"}))
    token = generate(settings, OWNER, TokenType.CANARY_URL, "url")
    store.put_token(token)

    client.get("/t/" + token.trigger_key, headers={"X-Forwarded-For": "203.0.113.4",
                                                   "User-Agent": "curl/8.4.0"})

    assert len(sqs.messages) == 1
    assert sqs.messages[0]["token_id"] == token.token_id
    # Nothing was sent from the listener itself.
    assert recorder.sent == []


def test_notifier_delivers_a_queued_alert(store, settings, monkeypatch):
    recorder = RecordingChannel()
    monkeypatch.setitem(dispatcher._SENDERS, ChannelType.SLACK, recorder)
    store.put_channel(AlertChannel(owner_id=OWNER, type=ChannelType.SLACK, name="soc",
                                   config={"url": "https://hooks.slack.com/services/x"}))
    token = generate(settings, OWNER, TokenType.CANARY_URL, "url")
    store.put_token(token)

    from backend.detect.events import record_trigger
    from backend.models import Vector

    event = record_trigger(store, settings, token, Vector.HTTP,
                           source_ip="203.0.113.4", user_agent="curl/8.4.0")

    result = notifier_handler.handler({"Records": [{
        "messageId": "m1",
        "body": json.dumps({"token_id": token.token_id, "event": event.to_dict()}),
    }]}, None)

    assert result["batchItemFailures"] == []
    assert len(recorder.sent) == 1


def test_notifier_reports_only_the_failing_message(store, settings, monkeypatch):
    recorder = RecordingChannel()
    monkeypatch.setitem(dispatcher._SENDERS, ChannelType.SLACK, recorder)
    store.put_channel(AlertChannel(owner_id=OWNER, type=ChannelType.SLACK, name="soc",
                                   config={"url": "https://hooks.slack.com/services/x"}))
    token = generate(settings, OWNER, TokenType.CANARY_URL, "url")
    store.put_token(token)

    from backend.detect.events import record_trigger
    from backend.models import Vector

    event = record_trigger(store, settings, token, Vector.HTTP,
                           source_ip="203.0.113.4", user_agent="curl/8.4.0")

    result = notifier_handler.handler({"Records": [
        {"messageId": "good",
         "body": json.dumps({"token_id": token.token_id, "event": event.to_dict()})},
        {"messageId": "bad", "body": "not json"},
    ]}, None)

    # Only the malformed record goes back on the queue; one poison message
    # must not force a re-send of everything else in the batch.
    assert [f["itemIdentifier"] for f in result["batchItemFailures"]] == ["bad"]
    assert len(recorder.sent) == 1


def test_notifier_drops_alerts_for_deleted_tokens(store, settings):
    result = notifier_handler.handler({"Records": [{
        "messageId": "m1",
        "body": json.dumps({"token_id": "tkn_gone", "event": {}}),
    }]}, None)
    assert result["batchItemFailures"] == []
