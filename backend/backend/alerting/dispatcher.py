"""Alert fan-out, with the noise controls that make the thing liveable.

Three gates sit between a trigger and someone's phone:

  1. **Severity** — below `alert_min_severity` the event is recorded but never
     paged on. Self-tests never page at all.
  2. **Delivery dedup** — a `claim_once` on the event id, so a retried Lambda
     invocation or a duplicated SNS delivery can't double-page.
  3. **Per-actor cooldown** — one alert per (token, source IP) per cooldown
     window. An attacker looping over a decoy file gets you one page, not two
     hundred; a *different* IP touching the same token pages immediately,
     because that's new information.
"""

from __future__ import annotations

import logging
import time
from typing import Callable, Dict, List, Optional

from ..config import Settings
from ..models import AlertChannel, ChannelType, Token, TriggerEvent
from ..storage.base import Store
from .senders import SendError, send_email, send_slack, send_sms, send_webhook

log = logging.getLogger("tripwire.alerting")

_SENDERS: Dict[ChannelType, Callable] = {
    ChannelType.SLACK: send_slack,
    ChannelType.EMAIL: send_email,
    ChannelType.SMS: send_sms,
    ChannelType.WEBHOOK: send_webhook,
}


def deliver_event(
    store: Store,
    settings: Settings,
    token: Token,
    event: TriggerEvent,
    dashboard_url: str = "",
    sleep: Callable[[float], None] = time.sleep,
) -> Dict[str, object]:
    """Send `event` to every channel the token is wired to.

    Runs *after* the listener has already answered the attacker, so a slow
    Slack webhook can never be used to fingerprint a canary by response time.
    Returns a small result dict, mostly for tests and the API's "send test
    alert" endpoint.
    """
    result: Dict[str, object] = {"sent": [], "failed": [], "skipped": None}

    if event.suppression_reason:
        result["skipped"] = event.suppression_reason
        return result

    # Idempotency first: the same event id must never page twice, however it
    # got here (Lambda retry, duplicated SNS delivery, a manual replay).
    if not store.claim_once("delivered:{}".format(event.event_id), 3600):
        result["skipped"] = "duplicate delivery for event {}".format(event.event_id)
        return result

    cooldown_key = "alert:{}:{}".format(token.token_id, event.source_ip or "unknown")
    if not store.claim_once(cooldown_key, settings.alert_cooldown_s):
        reason = "cooldown: already alerted for this token+source within {}s".format(
            settings.alert_cooldown_s
        )
        _mark_suppressed(store, event, reason)
        result["skipped"] = reason
        return result

    channels = _channels_for(store, token)
    if not channels:
        reason = "no alert channels configured for this owner"
        _mark_suppressed(store, event, reason)
        result["skipped"] = reason
        return result

    for channel in channels:
        try:
            _send_with_retry(settings, channel, token, event, dashboard_url, sleep)
            channel.last_sent_at = time.time()
            channel.last_error = None
            result["sent"].append(channel.channel_id)  # type: ignore[union-attr]
        except Exception as exc:
            # One dead channel must not stop the others: the whole point of
            # having Slack *and* email is that one of them is down.
            log.warning("alert delivery failed channel=%s: %s", channel.channel_id, exc)
            channel.last_error = "{}: {}".format(type(exc).__name__, exc)[:300]
            result["failed"].append(  # type: ignore[union-attr]
                {"channel_id": channel.channel_id, "error": channel.last_error}
            )
        store.put_channel(channel)

    if result["sent"]:
        event.alerted = True
        store.put_event(event)
    return result


def _send_with_retry(settings, channel, token, event, dashboard_url, sleep) -> None:
    sender = _SENDERS.get(channel.type)
    if sender is None:
        raise SendError("no sender for channel type {}".format(channel.type))
    last: Optional[Exception] = None
    for attempt in range(settings.alert_max_attempts):
        try:
            sender(settings, channel, token, event, dashboard_url)
            return
        except Exception as exc:
            last = exc
            if attempt + 1 < settings.alert_max_attempts:
                sleep(min(2 ** attempt, 8))
    raise last if last else SendError("unknown send failure")


def _channels_for(store: Store, token: Token) -> List[AlertChannel]:
    all_channels = [c for c in store.list_channels(token.owner_id) if c.enabled]
    if not token.channel_ids:
        return all_channels
    wanted = set(token.channel_ids)
    return [c for c in all_channels if c.channel_id in wanted]


def _mark_suppressed(store: Store, event: TriggerEvent, reason: str) -> None:
    event.suppression_reason = reason
    store.put_event(event)


def send_test_alert(
    store: Store,
    settings: Settings,
    token: Token,
    channel_id: Optional[str] = None,
) -> Dict[str, object]:
    """Fire a clearly-labelled test through the real senders.

    Bypasses every suppression gate on purpose: the question this answers is
    "is my Slack webhook still valid", and a cooldown silently swallowing the
    test would defeat it. The synthetic event is never written to the store.
    """
    from ..models import Classification, TriggerEvent, Vector

    event = TriggerEvent(
        owner_id=token.owner_id,
        token_id=token.token_id,
        token_type=token.type,
        vector=Vector.HTTP,
        source_ip="203.0.113.1",
        user_agent="TripWire-SelfTest/1.0",
        classification=Classification.SELF_TEST,
        severity=0,
        reasons=["This is a test alert requested from the dashboard. No token was triggered."],
        evidence={"method": "GET", "path": "/t/<test>", "test": True},
    )

    channels = _channels_for(store, token)
    if channel_id:
        channels = [c for c in channels if c.channel_id == channel_id]
    if not channels:
        return {"sent": [], "failed": [], "skipped": "no matching channels"}

    result: Dict[str, object] = {"sent": [], "failed": [], "skipped": None}
    for channel in channels:
        try:
            _send_with_retry(settings, channel, token, event, settings.dashboard_url, time.sleep)
            result["sent"].append(channel.channel_id)  # type: ignore[union-attr]
        except Exception as exc:
            result["failed"].append(  # type: ignore[union-attr]
                {"channel_id": channel.channel_id, "error": str(exc)[:300]}
            )
    return result
