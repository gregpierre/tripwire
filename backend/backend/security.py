"""Signature helpers shared by the ingest endpoints and outbound webhooks.

The ingest endpoints are the soft underbelly of a system like this: anyone who
can POST to `/ingest/cloudtrail` unauthenticated can fabricate a breach and
page your on-call at will. So every ingest path is HMAC-authenticated with a
timestamp, and every secret is derived from one root key rather than being a
separate thing to store and leak.
"""

from __future__ import annotations

import hashlib
import hmac
import time
from typing import Optional, Tuple

SIGNATURE_HEADER = "X-TripWire-Signature"
MAX_SKEW_S = 300


def derive_secret(signing_key: str, purpose: str) -> str:
    """Namespaced sub-key. A leaked DNS-ingest secret must not let anyone forge
    CloudTrail events."""
    return hmac.new(signing_key.encode(), purpose.encode(), hashlib.sha256).hexdigest()


def sign(secret: str, body: bytes, ts: Optional[int] = None) -> str:
    ts = int(ts if ts is not None else time.time())
    mac = hmac.new(secret.encode(), "{}.".format(ts).encode() + body, hashlib.sha256)
    return "t={},v1={}".format(ts, mac.hexdigest())


def verify(secret: str, body: bytes, header: Optional[str], max_skew_s: int = MAX_SKEW_S) -> Tuple[bool, str]:
    """Returns (ok, reason). Constant-time comparison, and a replay window so a
    captured signature can't be re-sent tomorrow."""
    if not header:
        return False, "missing signature"
    parts = dict(
        piece.split("=", 1) for piece in header.split(",") if "=" in piece
    )
    ts_raw, provided = parts.get("t"), parts.get("v1")
    if not ts_raw or not provided:
        return False, "malformed signature"
    try:
        ts = int(ts_raw)
    except ValueError:
        return False, "malformed timestamp"
    if abs(time.time() - ts) > max_skew_s:
        return False, "signature timestamp outside the {}s window".format(max_skew_s)
    expected = hmac.new(secret.encode(), "{}.".format(ts).encode() + body, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, provided):
        return False, "signature mismatch"
    return True, "ok"
