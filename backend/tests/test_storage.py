from __future__ import annotations

import time

import pytest

from backend.models import AlertChannel, ChannelType, TokenType, TriggerEvent, Vector
from backend.tokens.generators import generate


def test_token_round_trip_and_trigger_key_lookup(store, settings):
    token = generate(settings, "owner-a", TokenType.AWS_KEYS, "keys")
    store.put_token(token)

    assert store.get_token(token.token_id).name == "keys"
    # The listener only ever has the trigger key, never the token id.
    assert store.get_token_by_trigger_key(token.trigger_key).token_id == token.token_id
    assert store.get_token_by_trigger_key("nope") is None


def test_events_come_back_newest_first_and_filter_by_token(store, settings):
    now = time.time()
    for i in range(5):
        store.put_event(TriggerEvent(
            owner_id="owner-a", token_id="tkn_a" if i % 2 else "tkn_b",
            token_type=TokenType.CANARY_URL, vector=Vector.HTTP, ts=now + i,
        ))
    events = store.list_events("owner-a")
    assert len(events) == 5
    assert events[0].ts > events[-1].ts
    assert len(store.list_events("owner-a", token_id="tkn_a")) == 2
    assert len(store.list_events("owner-a", since=now + 3)) == 2
    assert store.list_events("someone-else") == []


def test_deleting_a_token_takes_its_events_with_it(store, settings):
    token = generate(settings, "owner-a", TokenType.CANARY_URL, "url")
    store.put_token(token)
    store.put_event(TriggerEvent(owner_id="owner-a", token_id=token.token_id,
                                 token_type=token.type, vector=Vector.HTTP))
    store.delete_token(token.token_id)

    assert store.get_token(token.token_id) is None
    assert store.get_token_by_trigger_key(token.trigger_key) is None
    assert store.list_events("owner-a") == []


def test_channels_round_trip(store):
    channel = AlertChannel(owner_id="owner-a", type=ChannelType.SLACK, name="soc",
                           config={"url": "https://hooks.slack.com/services/x"})
    store.put_channel(channel)
    assert store.get_channel(channel.channel_id).name == "soc"
    assert len(store.list_channels("owner-a")) == 1
    store.delete_channel(channel.channel_id)
    assert store.list_channels("owner-a") == []


def test_claim_once_is_first_writer_wins(store):
    assert store.claim_once("k", 60) is True
    assert store.claim_once("k", 60) is False


def test_state_respects_its_ttl(store):
    store.set_state("k", "v", ttl_s=60)
    assert store.get_state("k") == "v"
    store.set_state("k2", "v", ttl_s=-1)
    assert store.get_state("k2") is None


def test_dynamo_store_matches_the_interface():
    """We can't run DynamoDB here, but we can hold the two implementations to
    the same shape so the serverless deployment doesn't fail on a missing
    method the first time it's used in anger."""
    from backend.storage.base import Store
    from backend.storage.dynamo_store import DynamoStore
    from backend.storage.sqlite_store import SQLiteStore

    required = {n for n in dir(Store) if not n.startswith("_")}
    for impl in (DynamoStore, SQLiteStore):
        missing = [n for n in required if getattr(impl, n, None) is getattr(Store, n, None)]
        assert not missing, "{} does not implement {}".format(impl.__name__, missing)


def test_dynamo_event_sort_keys_order_chronologically():
    from backend.storage.dynamo_store import _ts_key

    keys = [_ts_key(t) for t in (1.0, 999999999.5, 1756300000.125)]
    assert keys == sorted(keys)
    assert all(len(k) == len(keys[0]) for k in keys)  # fixed width, or the sort breaks
