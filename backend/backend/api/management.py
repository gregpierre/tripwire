"""Management API — everything the dashboard talks to.

Every route is owner-scoped through the authenticated principal. A token id
belonging to someone else returns 404, not 403: confirming that an id exists
is itself a small leak, and there is no reason to hand it over.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response

from ..alerting.dispatcher import send_test_alert
from ..config import Settings, get_settings
from ..detect.timeline import build_incidents, summarize
from ..models import AlertChannel, Token, TokenStatus, TokenType
from ..storage import get_store
from ..storage.base import Store
from ..tokens.decoys import DECOY_FORMATS
from ..tokens.aws_canary import ProvisioningError, deprovision, provision
from ..tokens.generators import aws_credentials_file, generate
from .auth import Principal, get_principal
from .schemas import (
    CreateChannelRequest,
    CreateTokenRequest,
    UpdateTokenRequest,
)

router = APIRouter(prefix="/api", tags=["management"])


def _store() -> Store:
    return get_store()


def _owned_token(store: Store, token_id: str, principal: Principal) -> Token:
    token = store.get_token(token_id)
    if token is None or token.owner_id != principal.owner_id:
        raise HTTPException(status_code=404, detail="token not found")
    return token


# --- catalogue ------------------------------------------------------------

@router.get("/token-types")
async def token_types() -> Dict[str, Any]:
    """Drives the deploy wizard: every type, what it detects, what options it
    takes. Kept server-side so the two halves of the project can't drift."""
    catalogue = {
        TokenType.AWS_KEYS.value: {
            "label": "AWS access key",
            "detects": "Someone using a credential they found in your environment.",
            "vector": "cloudtrail",
            "options": {"region": "AWS region string to put in the credentials file"},
        },
        TokenType.API_KEY.value: {
            "label": "API key",
            "detects": "A planted API key being replayed against the API it claims to belong to.",
            "vector": "http",
            "options": {"prefix": "Key prefix, e.g. sk_live / gh_pat / xoxb"},
        },
        TokenType.CANARY_URL.value: {
            "label": "Canary URL",
            "detects": "Any request to a URL nobody legitimate should ever visit.",
            "vector": "http",
            "options": {},
        },
        TokenType.WEB_BUG.value: {
            "label": "Web bug (1x1 image)",
            "detects": "A document or email being opened.",
            "vector": "http",
            "options": {},
        },
        TokenType.DECOY_FILE.value: {
            "label": "Decoy file",
            "detects": "A planted file being opened, or the credentials inside it being used.",
            "vector": "http",
            "options": {
                "format": {name: meta["hint"] for name, meta in DECOY_FORMATS.items()},
                "filename": "Override the generated filename",
            },
        },
        TokenType.DB_ROW.value: {
            "label": "Honey database row",
            "detects": "A stolen database dump being used — someone mails the fake user or opens their profile URL.",
            "vector": "http/email",
            "options": {"table": "Target table name", "label": "Email local-part label"},
        },
        TokenType.HONEY_EMAIL.value: {
            "label": "Honey email address",
            "detects": "Mail sent to an address that only exists inside your data.",
            "vector": "email",
            "options": {"label": "Email local-part label, e.g. invoices"},
        },
        TokenType.DNS_TOKEN.value: {
            "label": "DNS token",
            "detects": "Resolution of a hostname that only your bait references. Works where egress HTTP is blocked.",
            "vector": "dns",
            "options": {},
        },
        TokenType.FAKE_ENDPOINT.value: {
            "label": "Fake endpoint in your own app",
            "detects": "Someone probing a route that exists only as bait (e.g. /admin/backup.zip).",
            "vector": "webhook",
            "options": {"path": "The decoy path you will add to your application"},
        },
    }
    return {"types": catalogue}


# --- tokens ---------------------------------------------------------------

@router.post("/tokens", status_code=201)
async def create_token(
    body: CreateTokenRequest,
    principal: Principal = Depends(get_principal),
    settings: Settings = Depends(get_settings),
) -> Dict[str, Any]:
    store = _store()
    try:
        token = generate(
            settings=settings,
            owner_id=principal.owner_id,
            token_type=body.type,
            name=body.name,
            description=body.description,
            placement=body.placement,
            options=body.options,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if token.type == TokenType.AWS_KEYS and settings.aws_token_mode == "live":
        try:
            live = provision(settings, token)
        except ProvisioningError as exc:
            # Better a failed creation than a token that sits on the dashboard
            # marked "armed" while being incapable of ever firing.
            raise HTTPException(status_code=502, detail=str(exc))
        token.artifacts.update(live)
        token.trigger_key = live["aws_access_key_id"]
        token.artifacts["credentials_file"] = aws_credentials_file(
            live["aws_access_key_id"], live["aws_secret_access_key"],
            token.artifacts.get("region", settings.aws_region),
        )
        token.artifacts["deploy_hint"] = (
            "Drop into ~/.aws/credentials, a CI secret, or a committed config file. "
            "This is a real IAM key with a deny-all permissions boundary: every use of "
            "it is authenticated, logged to CloudTrail, and denied."
        )

    token.channel_ids = body.channel_ids
    token.ignore_sources = body.ignore_sources
    store.put_token(token)
    return token.to_dict()


@router.get("/tokens")
async def list_tokens(
    limit: int = Query(default=100, ge=1, le=500),
    principal: Principal = Depends(get_principal),
) -> Dict[str, Any]:
    tokens = _store().list_tokens(principal.owner_id, limit=limit)
    # The list view doesn't need the full decoy file contents.
    out = []
    for token in tokens:
        d = token.to_dict()
        d["artifacts"] = {k: v for k, v in d["artifacts"].items() if k != "content"}
        out.append(d)
    return {"tokens": out}


@router.get("/tokens/{token_id}")
async def get_token(
    token_id: str, principal: Principal = Depends(get_principal)
) -> Dict[str, Any]:
    return _owned_token(_store(), token_id, principal).to_dict()


@router.patch("/tokens/{token_id}")
async def update_token(
    token_id: str,
    body: UpdateTokenRequest,
    principal: Principal = Depends(get_principal),
) -> Dict[str, Any]:
    store = _store()
    token = _owned_token(store, token_id, principal)
    if body.name is not None:
        token.name = body.name
    if body.description is not None:
        token.description = body.description
    if body.placement is not None:
        token.placement = body.placement
    if body.channel_ids is not None:
        token.channel_ids = body.channel_ids
    if body.ignore_sources is not None:
        token.ignore_sources = body.ignore_sources
    if body.status is not None:
        try:
            token.status = TokenStatus(body.status)
        except ValueError:
            raise HTTPException(status_code=400, detail="invalid status")
    store.put_token(token)
    return token.to_dict()


@router.delete("/tokens/{token_id}", status_code=204)
async def delete_token(
    token_id: str,
    principal: Principal = Depends(get_principal),
    settings: Settings = Depends(get_settings),
) -> Response:
    store = _store()
    token = _owned_token(store, token_id, principal)
    # Retire the IAM user too, or every deleted live token leaves a real
    # credential behind in the honeypot account.
    deprovision(settings, token)
    store.delete_token(token_id)
    return Response(status_code=204)


@router.get("/tokens/{token_id}/download")
async def download_decoy(
    token_id: str, principal: Principal = Depends(get_principal)
) -> Response:
    """Serve the decoy file itself. Authenticated — the bait is only useful if
    the attacker finds it where you planted it, not by fetching it from us."""
    token = _owned_token(_store(), token_id, principal)
    if token.type != TokenType.DECOY_FILE:
        raise HTTPException(status_code=400, detail="this token has no file to download")
    artifacts = token.artifacts or {}
    content = artifacts.get("content")
    if content is None:
        raise HTTPException(status_code=409, detail="token has no stored file content")
    filename = artifacts.get("filename", "decoy.txt")
    return Response(
        content=content,
        media_type=artifacts.get("content_type", "application/octet-stream"),
        headers={
            "Content-Disposition": 'attachment; filename="{}"'.format(filename),
            "Cache-Control": "no-store",
        },
    )


@router.post("/tokens/{token_id}/test-alert")
async def test_alert(
    token_id: str,
    channel_id: Optional[str] = None,
    principal: Principal = Depends(get_principal),
    settings: Settings = Depends(get_settings),
) -> Dict[str, Any]:
    store = _store()
    token = _owned_token(store, token_id, principal)
    return send_test_alert(store, settings, token, channel_id)


# --- events, incidents, stats --------------------------------------------

@router.get("/events")
async def list_events(
    token_id: Optional[str] = None,
    since: Optional[float] = None,
    limit: int = Query(default=200, ge=1, le=1000),
    include_benign: bool = True,
    principal: Principal = Depends(get_principal),
) -> Dict[str, Any]:
    store = _store()
    if token_id:
        _owned_token(store, token_id, principal)
    events = store.list_events(principal.owner_id, token_id=token_id, since=since, limit=limit)
    if not include_benign:
        events = [e for e in events if e.classification.value in ("suspect", "scanner")]
    return {"events": [e.to_dict() for e in events]}


@router.get("/incidents")
async def list_incidents(
    since: Optional[float] = None,
    limit: int = Query(default=500, ge=1, le=2000),
    include_benign: bool = False,
    principal: Principal = Depends(get_principal),
    settings: Settings = Depends(get_settings),
) -> Dict[str, Any]:
    """Events grouped into attack timelines. This is the view that answers
    'what happened', as opposed to 'what fired'."""
    events = _store().list_events(principal.owner_id, since=since, limit=limit)
    incidents = build_incidents(events, gap_s=settings.incident_gap_s, include_benign=include_benign)
    return {"incidents": [i.to_dict() for i in incidents]}


@router.get("/stats")
async def stats(
    since: Optional[float] = None,
    limit: int = Query(default=2000, ge=1, le=5000),
    principal: Principal = Depends(get_principal),
) -> Dict[str, Any]:
    store = _store()
    events = store.list_events(principal.owner_id, since=since, limit=limit)
    tokens = store.list_tokens(principal.owner_id, limit=500)
    summary = summarize(events)
    summary["tokens"] = {
        "total": len(tokens),
        "armed": sum(1 for t in tokens if t.status == TokenStatus.ARMED),
        "triggered": sum(1 for t in tokens if t.status == TokenStatus.TRIGGERED),
        "disabled": sum(1 for t in tokens if t.status == TokenStatus.DISABLED),
    }
    return summary


# --- alert channels -------------------------------------------------------

@router.post("/channels", status_code=201)
async def create_channel(
    body: CreateChannelRequest, principal: Principal = Depends(get_principal)
) -> Dict[str, Any]:
    _validate_channel_config(body)
    channel = AlertChannel(
        owner_id=principal.owner_id, type=body.type, name=body.name,
        config=body.config, enabled=body.enabled,
    )
    _store().put_channel(channel)
    return channel.redacted()


@router.get("/channels")
async def list_channels(principal: Principal = Depends(get_principal)) -> Dict[str, Any]:
    return {"channels": [c.redacted() for c in _store().list_channels(principal.owner_id)]}


@router.delete("/channels/{channel_id}", status_code=204)
async def delete_channel(
    channel_id: str, principal: Principal = Depends(get_principal)
) -> Response:
    store = _store()
    channel = store.get_channel(channel_id)
    if channel is None or channel.owner_id != principal.owner_id:
        raise HTTPException(status_code=404, detail="channel not found")
    store.delete_channel(channel_id)
    return Response(status_code=204)


def _validate_channel_config(body: CreateChannelRequest) -> None:
    config = body.config or {}
    if body.type.value in ("slack", "webhook"):
        url = config.get("url", "")
        if not url.startswith("https://"):
            raise HTTPException(status_code=400, detail="channel url must be https")
        if body.type.value == "slack" and "hooks.slack.com" not in url:
            raise HTTPException(status_code=400, detail="not a Slack webhook url")
    elif body.type.value == "email":
        address = config.get("address", "")
        if "@" not in address or len(address) > 254:
            raise HTTPException(status_code=400, detail="invalid email address")
    elif body.type.value == "sms":
        number = config.get("phone_number", "")
        if not number.startswith("+") or not number[1:].isdigit():
            raise HTTPException(status_code=400, detail="phone_number must be E.164, e.g. +14155550123")
