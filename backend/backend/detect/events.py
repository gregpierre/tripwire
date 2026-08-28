"""The trigger pipeline: raw request in, stored+classified event out.

Called by every listener (HTTP, DNS ingest, CloudTrail ingest, mail ingest) so
all vectors get identical enrichment, classification and alerting.
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional

from ..config import Settings
from ..models import Classification, Geo, Token, TokenStatus, TriggerEvent, Vector
from ..storage.base import Store
from .classify import classify, should_alert
from .enrich import geolocate, parse_user_agent

log = logging.getLogger("tripwire.detect")


def record_trigger(
    store: Store,
    settings: Settings,
    token: Token,
    vector: Vector,
    source_ip: Optional[str] = None,
    user_agent: Optional[str] = None,
    evidence: Optional[Dict[str, Any]] = None,
    owner_ignore_sources: Optional[List[str]] = None,
) -> TriggerEvent:
    """Classify, persist, and update the token. Does not send alerts — see
    `alerting.dispatcher.deliver_event`, which the listener runs *after* it has
    already replied to the attacker."""
    evidence = dict(evidence or {})
    ua_info = parse_user_agent(user_agent)
    is_first = token.trigger_count == 0

    classification, severity, reasons = classify(
        token=token,
        vector=vector,
        source_ip=source_ip,
        user_agent=user_agent,
        ua_info=ua_info,
        evidence=evidence,
        owner_ignore_sources=owner_ignore_sources,
        is_first_trigger=is_first,
    )

    # Don't spend a geo lookup on our own test traffic.
    geo = Geo() if classification == Classification.SELF_TEST else geolocate(settings, source_ip)

    evidence["client"] = ua_info

    event = TriggerEvent(
        owner_id=token.owner_id,
        token_id=token.token_id,
        token_type=token.type,
        vector=vector,
        source_ip=source_ip,
        user_agent=user_agent,
        geo=geo,
        classification=classification,
        severity=severity,
        reasons=reasons,
        evidence=evidence,
    )

    if not should_alert(classification, severity, settings.alert_min_severity):
        event.suppression_reason = (
            "classified {} (severity {} < threshold {})".format(
                classification.value, severity, settings.alert_min_severity
            )
        )

    store.put_event(event)

    # Only unattributed traffic burns a token. Your own testing, a Slack
    # unfurl and Googlebot all get counted and stored, but leave the token
    # armed — otherwise the dashboard fills up with red that means nothing and
    # people stop reading it.
    token.trigger_count += 1
    token.last_triggered_at = event.ts
    burns_token = classification in (Classification.SUSPECT, Classification.SCANNER)
    if burns_token and token.status == TokenStatus.ARMED:
        token.status = TokenStatus.TRIGGERED
    store.put_token(token)

    log.info(
        "trigger token=%s type=%s vector=%s class=%s sev=%d ip=%s",
        token.token_id, token.type.value, vector.value,
        classification.value, severity, source_ip,
    )
    return event


def resolve_token(store: Store, candidates: List[Optional[str]]) -> Optional[Token]:
    """Find the token behind a request, trying each candidate trigger key in
    order (URL path segment, bearer token, basic-auth password, DNS label).

    Deliberately silent on misses: the caller must respond identically whether
    or not the key existed, so an attacker can't use response differences to
    tell a canary host from an ordinary one.
    """
    for candidate in candidates:
        if not candidate:
            continue
        token = store.get_token_by_trigger_key(candidate)
        if token is not None:
            return token
    return None
