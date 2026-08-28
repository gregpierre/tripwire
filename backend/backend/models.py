"""Domain objects shared by the generator, detection, storage and alerting layers.

Deliberately plain dataclasses, not ORM rows: the same objects are written to
SQLite locally and to DynamoDB in the deployed stack, so they have to survive a
round-trip through JSON without dragging a session or a driver along with them.
"""

from __future__ import annotations

import time
import uuid
from dataclasses import asdict, dataclass, field
from enum import Enum
from typing import Any, Dict, List, Optional


class TokenType(str, Enum):
    """What kind of bait this is. The value is stable and part of the API."""

    AWS_KEYS = "aws_keys"            # fake AKIA.../secret pair, caught via CloudTrail ingest
    API_KEY = "api_key"              # fake bearer key, caught when replayed at our listener
    CANARY_URL = "canary_url"        # bare URL, any request is a trigger
    WEB_BUG = "web_bug"              # 1x1 PNG for documents and email bodies
    DECOY_FILE = "decoy_file"        # passwords.txt / .env / .html that beacons or leads to a canary
    DB_ROW = "db_row"                # honey row: fake user with a honey email + canary URL
    HONEY_EMAIL = "honey_email"      # unique address; inbound mail is a trigger
    DNS_TOKEN = "dns_token"          # unique subdomain; resolution is a trigger
    FAKE_ENDPOINT = "fake_endpoint"  # a path you wire into your own app (e.g. /admin/backup.zip)


class TokenStatus(str, Enum):
    ARMED = "armed"
    TRIGGERED = "triggered"
    DISABLED = "disabled"


class Vector(str, Enum):
    """How the trigger reached us. Different vectors carry different evidence."""

    HTTP = "http"
    DNS = "dns"
    CLOUDTRAIL = "cloudtrail"
    EMAIL = "email"
    WEBHOOK = "webhook"


class Classification(str, Enum):
    """What we think fired the token. See detect/classify.py for the rules."""

    SUSPECT = "suspect"        # unattributed — the signal you actually care about
    SELF_TEST = "self_test"    # came from an owner-declared ignore range
    LINK_PREVIEW = "link_preview"  # Slack/Teams/Outlook unfurling the URL
    CRAWLER = "crawler"        # declared search/monitoring bot
    SCANNER = "scanner"        # mass internet scanner hitting the raw path


def _now() -> float:
    return time.time()


def _new_id(prefix: str) -> str:
    return "{}_{}".format(prefix, uuid.uuid4().hex[:16])


@dataclass
class Token:
    owner_id: str
    type: TokenType
    name: str
    token_id: str = field(default_factory=lambda: _new_id("tkn"))
    # Short, high-entropy id that appears in the bait itself (URL path, email
    # local part, DNS label). Kept separate from token_id so the public value
    # can be rotated without breaking dashboard links.
    trigger_key: str = ""
    description: str = ""
    # Free-text "where did you plant this", straight from the deploy wizard.
    # At 3am this is the single most useful field in the whole record.
    placement: str = ""
    status: TokenStatus = TokenStatus.ARMED
    created_at: float = field(default_factory=_now)
    last_triggered_at: Optional[float] = None
    trigger_count: int = 0
    # Type-specific generated material (fake access key id, honey email, ...).
    # Never contains anything that is secret to the *user* — it is all bait.
    artifacts: Dict[str, Any] = field(default_factory=dict)
    # Channel ids to alert on. Empty means "all of the owner's channels".
    channel_ids: List[str] = field(default_factory=list)
    # CIDRs / exact IPs that are known-good for this token (your CI, your VPN).
    ignore_sources: List[str] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        d = asdict(self)
        d["type"] = self.type.value
        d["status"] = self.status.value
        return d

    @classmethod
    def from_dict(cls, d: Dict[str, Any]) -> "Token":
        d = dict(d)
        d["type"] = TokenType(d["type"])
        d["status"] = TokenStatus(d["status"])
        known = {f for f in cls.__dataclass_fields__}  # tolerate forward-compat fields
        return cls(**{k: v for k, v in d.items() if k in known})


@dataclass
class Geo:
    country: Optional[str] = None
    region: Optional[str] = None
    city: Optional[str] = None
    lat: Optional[float] = None
    lon: Optional[float] = None
    asn: Optional[str] = None
    org: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class TriggerEvent:
    owner_id: str
    token_id: str
    token_type: TokenType
    vector: Vector
    event_id: str = field(default_factory=lambda: _new_id("evt"))
    ts: float = field(default_factory=_now)
    source_ip: Optional[str] = None
    user_agent: Optional[str] = None
    geo: Geo = field(default_factory=Geo)
    classification: Classification = Classification.SUSPECT
    # 0-100. Drives whether we page, digest, or just record.
    severity: int = 50
    # Human-readable reasons behind the classification/severity, so the
    # dashboard can explain itself instead of showing a bare number.
    reasons: List[str] = field(default_factory=list)
    # Vector-specific evidence: HTTP path/method/referer, CloudTrail eventName,
    # DNS query type, mail headers. Kept as a bag so new vectors don't need a
    # schema migration.
    evidence: Dict[str, Any] = field(default_factory=dict)
    # Set when the alert pipeline suppressed the page (cooldown, low severity).
    alerted: bool = False
    suppression_reason: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        d = asdict(self)
        d["token_type"] = self.token_type.value
        d["vector"] = self.vector.value
        d["classification"] = self.classification.value
        return d

    @classmethod
    def from_dict(cls, d: Dict[str, Any]) -> "TriggerEvent":
        d = dict(d)
        d["token_type"] = TokenType(d["token_type"])
        d["vector"] = Vector(d["vector"])
        d["classification"] = Classification(d.get("classification", "suspect"))
        d["geo"] = Geo(**(d.get("geo") or {}))
        known = {f for f in cls.__dataclass_fields__}
        return cls(**{k: v for k, v in d.items() if k in known})


class ChannelType(str, Enum):
    SLACK = "slack"
    EMAIL = "email"
    SMS = "sms"
    WEBHOOK = "webhook"


@dataclass
class AlertChannel:
    owner_id: str
    type: ChannelType
    name: str
    channel_id: str = field(default_factory=lambda: _new_id("ch"))
    # {"url": ...} for slack/webhook, {"address": ...} for email,
    # {"phone_number": ...} for sms.
    config: Dict[str, Any] = field(default_factory=dict)
    enabled: bool = True
    created_at: float = field(default_factory=_now)
    last_error: Optional[str] = None
    last_sent_at: Optional[float] = None

    def to_dict(self) -> Dict[str, Any]:
        d = asdict(self)
        d["type"] = self.type.value
        return d

    @classmethod
    def from_dict(cls, d: Dict[str, Any]) -> "AlertChannel":
        d = dict(d)
        d["type"] = ChannelType(d["type"])
        known = {f for f in cls.__dataclass_fields__}
        return cls(**{k: v for k, v in d.items() if k in known})

    def redacted(self) -> Dict[str, Any]:
        """Channel config holds webhook URLs, which are bearer secrets."""
        d = self.to_dict()
        cfg = dict(d.get("config") or {})
        if "url" in cfg:
            cfg["url"] = _mask_url(cfg["url"])
        if "phone_number" in cfg:
            cfg["phone_number"] = _mask_tail(cfg["phone_number"])
        d["config"] = cfg
        return d


def _mask_url(url: str) -> str:
    if len(url) <= 24:
        return "***"
    return url[:24] + "…" + url[-4:]


def _mask_tail(value: str, keep: int = 4) -> str:
    if len(value) <= keep:
        return "*" * len(value)
    return "*" * (len(value) - keep) + value[-keep:]
