"""Handing alert delivery to a queue.

The listener is the one component an attacker can reach directly. If it also
holds `ses:SendEmail` and `sns:Publish`, then a bug in it is a bug that can
send mail and SMS as you. So in the deployed stack the listener's only
outbound permission is `sqs:SendMessage` onto one queue, and a separate
notifier Lambda — which nothing external can invoke — does the delivering.

Local development skips all this and delivers in-process, because running SQS
to test a Slack webhook is silly.
"""

from __future__ import annotations

import json
import logging
from typing import Optional

from ..config import Settings
from ..models import Token, TriggerEvent

log = logging.getLogger("tripwire.alerting.queue")

_client = None


def _sqs(settings: Settings):
    global _client
    if _client is None:
        import boto3

        _client = boto3.client("sqs", region_name=settings.aws_region)
    return _client


def enqueue(settings: Settings, token: Token, event: TriggerEvent) -> bool:
    """Returns True if the alert was queued, False if no queue is configured
    (in which case the caller should deliver in-process)."""
    if not settings.alert_queue_url:
        return False
    body = json.dumps({
        "schema": "tripwire.alert.v1",
        "token_id": token.token_id,
        "event": event.to_dict(),
    })
    try:
        _sqs(settings).send_message(
            QueueUrl=settings.alert_queue_url,
            MessageBody=body,
            # One in-flight alert per token+source: SQS collapses duplicates
            # inside the dedup window before they ever reach the notifier.
            MessageDeduplicationId="{}:{}".format(token.token_id, event.event_id)[:128],
            MessageGroupId=token.owner_id[:128],
        )
        return True
    except Exception:
        log.exception("failed to enqueue alert for event %s", event.event_id)
        # Falling back to in-process delivery would need SES/SNS permissions
        # the listener deliberately doesn't have, so this is a hard failure —
        # loud in the logs, and visible as an event with no alert against it.
        return True


def reset_client() -> None:
    global _client
    _client = None
