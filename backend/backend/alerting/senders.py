"""Channel senders. Each one raises on failure; retry policy lives in the
dispatcher so every channel gets the same treatment."""

from __future__ import annotations

import hashlib
import hmac
import json
import time
from typing import Any, Dict

from ..config import Settings
from ..models import AlertChannel, Token, TriggerEvent
from . import render


class SendError(RuntimeError):
    pass


def send_slack(settings: Settings, channel: AlertChannel, token: Token, event: TriggerEvent,
               dashboard_url: str = "") -> None:
    import requests

    url = (channel.config or {}).get("url")
    if not url:
        raise SendError("slack channel has no webhook url")
    resp = requests.post(
        url, json=render.slack_payload(token, event, dashboard_url),
        timeout=settings.alert_timeout_s,
    )
    if resp.status_code >= 300:
        raise SendError("slack webhook returned {}: {}".format(resp.status_code, resp.text[:200]))


def send_webhook(settings: Settings, channel: AlertChannel, token: Token, event: TriggerEvent,
                 dashboard_url: str = "") -> None:
    """Generic webhook, signed so the receiver can tell a real alert from a
    forged one. Same scheme as Stripe's: timestamped payload, HMAC-SHA256."""
    import requests

    cfg = channel.config or {}
    url = cfg.get("url")
    if not url:
        raise SendError("webhook channel has no url")
    body = json.dumps(render.webhook_payload(token, event), separators=(",", ":"))
    ts = str(int(time.time()))
    secret = cfg.get("secret") or settings.signing_key
    signature = hmac.new(
        secret.encode(), "{}.{}".format(ts, body).encode(), hashlib.sha256
    ).hexdigest()
    resp = requests.post(
        url,
        data=body.encode(),
        headers={
            "Content-Type": "application/json",
            "X-TripWire-Signature": "t={},v1={}".format(ts, signature),
        },
        timeout=settings.alert_timeout_s,
    )
    if resp.status_code >= 300:
        raise SendError("webhook returned {}".format(resp.status_code))


def send_email(settings: Settings, channel: AlertChannel, token: Token, event: TriggerEvent,
               dashboard_url: str = "") -> None:
    """SES when we're on AWS, SMTP otherwise (so a self-hoster isn't forced
    into an AWS account just to get mail)."""
    address = (channel.config or {}).get("address")
    if not address:
        raise SendError("email channel has no address")
    if not settings.alert_from_email:
        raise SendError("TRIPWIRE_ALERT_FROM_EMAIL is not configured")

    subject = render.subject(token, event)
    body = render.text_body(token, event, dashboard_url)

    if settings.smtp_host:
        _send_smtp(settings, address, subject, body)
        return
    _send_ses(settings, address, subject, body)


def _send_ses(settings: Settings, address: str, subject: str, body: str) -> None:
    import boto3

    client = boto3.client("ses", region_name=settings.aws_region)
    kwargs: Dict[str, Any] = {
        "Source": settings.alert_from_email,
        "Destination": {"ToAddresses": [address]},
        "Message": {
            "Subject": {"Data": subject, "Charset": "UTF-8"},
            "Body": {"Text": {"Data": body, "Charset": "UTF-8"}},
        },
    }
    if settings.ses_configuration_set:
        kwargs["ConfigurationSetName"] = settings.ses_configuration_set
    client.send_email(**kwargs)


def _send_smtp(settings: Settings, address: str, subject: str, body: str) -> None:
    import smtplib
    from email.message import EmailMessage

    msg = EmailMessage()
    msg["From"] = settings.alert_from_email
    msg["To"] = address
    msg["Subject"] = subject
    # Alerts are operationally urgent; ask clients to surface them.
    msg["X-Priority"] = "1"
    msg.set_content(body)

    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=settings.alert_timeout_s) as smtp:
        smtp.starttls()
        if settings.smtp_user:
            smtp.login(settings.smtp_user, settings.smtp_password or "")
        smtp.send_message(msg)


def send_sms(settings: Settings, channel: AlertChannel, token: Token, event: TriggerEvent,
             dashboard_url: str = "") -> None:
    import boto3

    number = (channel.config or {}).get("phone_number")
    if not number:
        raise SendError("sms channel has no phone_number")
    client = boto3.client("sns", region_name=settings.aws_region)
    attrs = {
        # Transactional gets better delivery and doesn't get filtered as promo.
        "AWS.SNS.SMS.SMSType": {"DataType": "String", "StringValue": "Transactional"},
    }
    if settings.sns_sender_id:
        attrs["AWS.SNS.SMS.SenderID"] = {"DataType": "String", "StringValue": settings.sns_sender_id}
    client.publish(
        PhoneNumber=number,
        Message=render.sms_body(token, event),
        MessageAttributes=attrs,
    )
