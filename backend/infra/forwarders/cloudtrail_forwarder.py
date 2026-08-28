"""CloudTrail -> TripWire ingest forwarder.

Runs in the honeypot AWS account. EventBridge hands it every CloudTrail
management event; it signs the record and POSTs it to `/ingest/cloudtrail`,
where the backend decides whether the access key belongs to a honeytoken.

Deliberately dependency-free (stdlib + the boto3 that Lambda already ships) so
it deploys as a single file with no build step — the less machinery sitting
between "credential used" and "phone buzzes", the better.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import os
import time
import urllib.error
import urllib.request

log = logging.getLogger()
log.setLevel(logging.INFO)

INGEST_URL = os.environ["TRIPWIRE_INGEST_URL"]
SIGNING_KEY_PARAM = os.environ["TRIPWIRE_SIGNING_KEY_SSM_PARAM"]
TIMEOUT_S = float(os.environ.get("TRIPWIRE_INGEST_TIMEOUT", "5"))

_signing_key = None


def _root_key() -> str:
    """Cached for the container's lifetime — one SSM call per cold start."""
    global _signing_key
    if _signing_key is None:
        import boto3

        ssm = boto3.client("ssm")
        _signing_key = ssm.get_parameter(Name=SIGNING_KEY_PARAM, WithDecryption=True)[
            "Parameter"
        ]["Value"]
    return _signing_key


def _purpose_secret(purpose: str) -> str:
    # Must match backend/security.py:derive_secret exactly.
    return hmac.new(_root_key().encode(), purpose.encode(), hashlib.sha256).hexdigest()


def _sign(body: bytes) -> str:
    ts = int(time.time())
    mac = hmac.new(
        _purpose_secret("cloudtrail").encode(), "{}.".format(ts).encode() + body, hashlib.sha256
    )
    return "t={},v1={}".format(ts, mac.hexdigest())


def handler(event, context):
    """EventBridge delivers one CloudTrail record per invocation in `detail`.

    We forward everything and let the backend decide: it is the only component
    that knows which access key ids are honeytokens, and keeping that knowledge
    out of the honeypot account means a compromise there reveals nothing about
    who is being protected.
    """
    detail = event.get("detail")
    if not detail:
        log.warning("event with no detail, ignoring")
        return {"forwarded": 0}

    body = json.dumps({"Records": [detail]}, separators=(",", ":")).encode()
    request = urllib.request.Request(
        INGEST_URL,
        data=body,
        headers={"Content-Type": "application/json", "X-TripWire-Signature": _sign(body)},
        method="POST",
    )

    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_S) as response:
            payload = json.loads(response.read().decode())
        log.info("forwarded %s: %s", detail.get("eventName"), payload)
        return {"forwarded": 1, "result": payload}
    except urllib.error.HTTPError as exc:
        # Raise so Lambda retries: a dropped record here is a missed breach.
        log.error("ingest rejected the record: %s %s", exc.code, exc.read()[:200])
        raise
