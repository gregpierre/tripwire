"""Notifier Lambda: drains the alert queue and does the actual sending.

Nothing but SQS can invoke this function, and it is the only component holding
SES/SNS permissions. Split out from the listener so the internet-facing code
path cannot send mail as you — see docs/IAM.md.
"""

from __future__ import annotations

import json
import logging
from typing import Any, Dict

from .alerting.dispatcher import deliver_event
from .config import get_settings
from .models import TriggerEvent
from .storage import get_store

logging.basicConfig(level="INFO")
log = logging.getLogger("tripwire.notifier")


def handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    """SQS batch handler. Reports per-message failures so a single bad record
    doesn't force the whole batch to be retried."""
    settings = get_settings()
    store = get_store()
    failures = []

    for record in event.get("Records", []):
        message_id = record.get("messageId")
        try:
            body = json.loads(record["body"])
            token = store.get_token(body["token_id"])
            if token is None:
                log.warning("alert for unknown token %s, dropping", body.get("token_id"))
                continue
            trigger = TriggerEvent.from_dict(body["event"])
            result = deliver_event(store, settings, token, trigger, settings.dashboard_url)
            log.info("delivered event=%s sent=%s failed=%s skipped=%s",
                     trigger.event_id, result["sent"], result["failed"], result["skipped"])
            if result["failed"] and not result["sent"]:
                # Every channel failed: let SQS retry the whole message.
                failures.append({"itemIdentifier": message_id})
        except Exception:
            log.exception("failed to process alert message %s", message_id)
            failures.append({"itemIdentifier": message_id})

    return {"batchItemFailures": failures}
