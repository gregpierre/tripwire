"""Public listeners — the endpoints an attacker actually touches.

Three properties matter more than anything else in this file:

1. **Indistinguishability.** The response to a live token, a retired token and
   a URL that was never a token must be byte-identical. If a canary answers
   differently from a 404, an attacker can probe a host and find your tokens.
2. **Speed.** Nothing slow happens before the response: no geo lookup, no
   Slack call. Alerting is queued and runs after the reply is on the wire, so
   response *time* can't be used to fingerprint a canary either.
3. **Never fail loudly.** An exception in the detection path must still return
   the decoy response. A 500 is a tell.
"""

from __future__ import annotations

import base64
import binascii
import json
import logging
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, BackgroundTasks, Header, HTTPException, Request, Response

from ..alerting.dispatcher import deliver_event
from ..alerting.queue import enqueue
from ..config import get_settings
from ..detect.events import record_trigger, resolve_token
from ..detect.enrich import client_ip, evidence_headers
from ..models import Vector
from ..security import SIGNATURE_HEADER, derive_secret, verify
from ..storage import get_store
from ..tokens.generators import ingest_secret
from .ratelimit import RateLimiter

log = logging.getLogger("tripwire.listener")
router = APIRouter()

_limiter = RateLimiter(capacity=30, refill_per_s=0.5)

# 1x1 transparent GIF. 43 bytes, no dependencies, renders everywhere that
# matters including old Outlook.
_PIXEL = binascii.unhexlify(
    "47494638396101000100800000000000ffffff21f90401000000002c000000000100010000020144003b"
)

_IMAGE_EXTS = (".png", ".gif", ".jpg", ".jpeg", ".ico", ".bmp", ".webp")
_MAX_INGEST_BODY = 256 * 1024


def _notify(store, settings, token, event) -> None:
    """Queue the alert if a queue is configured, otherwise deliver it here.

    Always runs after the response has been sent, so alerting latency can
    never be measured from outside.
    """
    if enqueue(settings, token, event):
        return
    deliver_event(store, settings, token, event, settings.dashboard_url)


# --- uniform decoy responses ---------------------------------------------

def _decoy_response(request: Request, first_segment: str) -> Response:
    """The response every listener returns, hit or miss.

    Shape is chosen from the *request*, never from whether a token matched:
    an image request gets a pixel, an API-shaped request gets a plausible auth
    error, everything else gets an ordinary 404.
    """
    if any(first_segment.lower().endswith(ext) for ext in _IMAGE_EXTS):
        return Response(
            content=_PIXEL,
            media_type="image/gif",
            headers={"Cache-Control": "no-store, no-cache, must-revalidate", "Pragma": "no-cache"},
        )

    accept = (request.headers.get("accept") or "").lower()
    wants_json = "application/json" in accept or request.headers.get("authorization")
    if wants_json:
        # Mirrors the shape of a real AWS/API auth failure — plausible enough
        # that a script keeps going and a human keeps digging.
        return Response(
            content=json.dumps({"message": "The security token included in the request is invalid."}),
            media_type="application/json",
            status_code=401,
            headers={"WWW-Authenticate": 'Bearer realm="api"'},
        )

    return Response(
        content=(
            "<html>\r\n<head><title>404 Not Found</title></head>\r\n"
            "<body>\r\n<center><h1>404 Not Found</h1></center>\r\n"
            "<hr><center>nginx</center>\r\n</body>\r\n</html>\r\n"
        ),
        media_type="text/html",
        status_code=404,
    )


def _strip_ext(segment: str) -> str:
    for ext in _IMAGE_EXTS + (".txt", ".js", ".css", ".json", ".html"):
        if segment.lower().endswith(ext):
            return segment[: -len(ext)]
    return segment


def _candidate_keys(request: Request, path_segment: Optional[str]) -> List[Optional[str]]:
    """Every place a trigger key might be hiding in this request.

    More than one, because different decoys embed the key differently: a URL
    token puts it in the path, a `.git-credentials` decoy puts it in the basic
    auth password, an API-key decoy in the bearer token.
    """
    candidates: List[Optional[str]] = []
    if path_segment:
        candidates.append(_strip_ext(path_segment))
        candidates.append(path_segment)

    auth = request.headers.get("authorization") or ""
    if auth.lower().startswith("bearer "):
        candidates.append(auth.split(" ", 1)[1].strip())
    elif auth.lower().startswith("basic "):
        try:
            decoded = base64.b64decode(auth.split(" ", 1)[1].strip()).decode("utf-8", "replace")
            if ":" in decoded:
                password = decoded.split(":", 1)[1]
                candidates.append(password)
                # Credential decoys wear a plausible prefix (glpat-, AKCp8-).
                if "-" in password:
                    candidates.append(password.rsplit("-", 1)[1])
        except (binascii.Error, ValueError):
            pass

    for header in ("x-api-key", "x-auth-token", "apikey"):
        value = request.headers.get(header)
        if value:
            candidates.append(value.strip())

    key_param = request.query_params.get("k") or request.query_params.get("token")
    if key_param:
        candidates.append(key_param)

    # Host-based tokens (wildcard DNS pointing at the listener).
    host = (request.headers.get("host") or "").split(":")[0]
    if host and "." in host:
        candidates.append(host.split(".")[0])

    return candidates


async def _handle_http_trigger(
    request: Request, background: BackgroundTasks, path: str, first_segment: str
) -> Response:
    response = _decoy_response(request, first_segment)
    settings = get_settings()
    source_ip = client_ip(request.headers, request.client.host if request.client else None,
                          settings.trusted_proxy_hops)

    # Rate limited clients still get the normal decoy back; we just stop
    # writing their events.
    if not _limiter.allow(source_ip or "unknown"):
        log.debug("rate limited %s", source_ip)
        return response

    try:
        store = get_store()
        token = resolve_token(store, _candidate_keys(request, first_segment))
        if token is None:
            return response

        evidence: Dict[str, Any] = {
            "method": request.method,
            "path": "/" + path.lstrip("/"),
            "query": dict(request.query_params),
            "headers": evidence_headers(request.headers),
            "http_version": request.scope.get("http_version"),
        }
        event = record_trigger(
            store=store, settings=settings, token=token, vector=Vector.HTTP,
            source_ip=source_ip, user_agent=request.headers.get("user-agent"),
            evidence=evidence,
        )
        background.add_task(_notify, store, settings, token, event)
    except Exception:
        # Detection failing is bad; leaking that this URL is special is worse.
        log.exception("trigger handling failed for %s", path)

    return response


@router.api_route(
    "/t/{path:path}",
    methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    include_in_schema=False,
)
async def http_listener(path: str, request: Request, background: BackgroundTasks) -> Response:
    first = path.split("/")[0] if path else ""
    return await _handle_http_trigger(request, background, "t/" + path, first)


@router.api_route(
    "/v1/{path:path}",
    methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
    include_in_schema=False,
)
async def api_key_listener(path: str, request: Request, background: BackgroundTasks) -> Response:
    """Where a planted API key gets replayed. The key is in the Authorization
    header rather than the path, so there is no path segment to match on."""
    return await _handle_http_trigger(request, background, "v1/" + path, "")


# --- ingest endpoints -----------------------------------------------------
# These are called by our own infrastructure (CloudTrail forwarder, DNS log
# processor, SES receipt handler) or by the user's own app. All HMAC-signed.

async def _signed_body(request: Request, purpose: str, secret: Optional[str] = None) -> Dict[str, Any]:
    body = await request.body()
    if len(body) > _MAX_INGEST_BODY:
        raise HTTPException(status_code=413, detail="body too large")
    settings = get_settings()
    secret = secret or derive_secret(settings.signing_key, purpose)
    ok, reason = verify(secret, body, request.headers.get(SIGNATURE_HEADER))
    if not ok:
        # Ingest is authenticated infrastructure, not a honeypot: a plain 401
        # here is correct and much easier to debug.
        raise HTTPException(status_code=401, detail=reason)
    try:
        return json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise HTTPException(status_code=400, detail="body must be JSON")


@router.post("/ingest/cloudtrail", include_in_schema=False)
async def ingest_cloudtrail(request: Request, background: BackgroundTasks) -> Dict[str, Any]:
    """CloudTrail records for the honeypot AWS account.

    Wired up by the EventBridge rule in infra/terraform: any API call whose
    `userIdentity.accessKeyId` is one of our fake keys lands here. The call
    always *fails* in the honeypot account — that failure is the detection.
    """
    payload = await _signed_body(request, "cloudtrail")
    records = payload.get("Records") or ([payload] if payload.get("eventName") else [])
    settings = get_settings()
    store = get_store()
    recorded = 0

    for record in records[:50]:
        identity = record.get("userIdentity") or {}
        access_key = identity.get("accessKeyId") or record.get("accessKeyId")
        token = resolve_token(store, [access_key])
        if token is None:
            continue
        evidence = {
            "event_name": record.get("eventName"),
            "event_source": record.get("eventSource"),
            "aws_region": record.get("awsRegion"),
            "error_code": record.get("errorCode"),
            "error_message": (record.get("errorMessage") or "")[:300],
            "access_key_id": access_key,
            "principal_type": identity.get("type"),
            "request_id": record.get("requestID"),
        }
        event = record_trigger(
            store=store, settings=settings, token=token, vector=Vector.CLOUDTRAIL,
            source_ip=record.get("sourceIPAddress"),
            user_agent=record.get("userAgent"),
            evidence=evidence,
        )
        background.add_task(_notify, store, settings, token, event)
        recorded += 1

    return {"recorded": recorded, "seen": len(records)}


@router.post("/ingest/dns", include_in_schema=False)
async def ingest_dns(request: Request, background: BackgroundTasks) -> Dict[str, Any]:
    """DNS resolutions of a honeytoken hostname.

    Fed by a Route53 Resolver query-log subscriber (or any nameserver that can
    POST). DNS tokens fire in environments where outbound HTTP is blocked but
    name resolution isn't — which is most of them.
    """
    payload = await _signed_body(request, "dns")
    query_name = (payload.get("query_name") or "").rstrip(".")
    label = query_name.split(".")[0] if query_name else None
    settings = get_settings()
    store = get_store()

    token = resolve_token(store, [label])
    if token is None:
        return {"recorded": 0}

    event = record_trigger(
        store=store, settings=settings, token=token, vector=Vector.DNS,
        source_ip=payload.get("source_ip"),
        user_agent=None,
        evidence={
            "query_name": query_name,
            "query_type": payload.get("query_type"),
            "resolver": payload.get("resolver"),
            # The resolver IP is usually the DNS server, not the attacker —
            # the dashboard says so rather than pretending it's a pin on a map.
            "source_is_resolver": True,
        },
    )
    background.add_task(_notify, store, settings, token, event)
    return {"recorded": 1}


@router.post("/ingest/email", include_in_schema=False)
async def ingest_email(request: Request, background: BackgroundTasks) -> Dict[str, Any]:
    """Inbound mail to a honey address, from the SES receipt rule."""
    payload = await _signed_body(request, "email")
    recipient = payload.get("recipient") or ""
    local_part = recipient.split("@")[0]
    # Addresses are `<label>.<trigger_key>@domain`.
    candidate = local_part.rsplit(".", 1)[-1] if "." in local_part else local_part
    settings = get_settings()
    store = get_store()

    token = resolve_token(store, [candidate, local_part])
    if token is None:
        return {"recorded": 0}

    event = record_trigger(
        store=store, settings=settings, token=token, vector=Vector.EMAIL,
        source_ip=payload.get("source_ip"),
        user_agent=payload.get("mail_user_agent"),
        evidence={
            "recipient": recipient,
            "mail_from": payload.get("mail_from"),
            "subject": (payload.get("subject") or "")[:200],
            "spf": payload.get("spf"),
            "dkim": payload.get("dkim"),
        },
    )
    background.add_task(_notify, store, settings, token, event)
    return {"recorded": 1}


@router.post("/ingest/webhook/{token_id}", include_in_schema=False)
async def ingest_user_webhook(
    token_id: str, request: Request, background: BackgroundTasks
) -> Dict[str, Any]:
    """For `fake_endpoint` tokens: the user's own application reports that
    someone hit the decoy route it hosts. Signed with the per-token secret
    handed out at generation time."""
    settings = get_settings()
    store = get_store()
    token = store.get_token(token_id)
    if token is None:
        # Unauthenticated caller, unknown id — say nothing useful.
        raise HTTPException(status_code=401, detail="unauthorized")

    payload = await _signed_body(
        request, "webhook", secret=ingest_secret(settings.signing_key, token_id)
    )
    event = record_trigger(
        store=store, settings=settings, token=token, vector=Vector.WEBHOOK,
        source_ip=payload.get("source_ip"),
        user_agent=payload.get("user_agent"),
        evidence={
            "method": payload.get("method"),
            "path": payload.get("path"),
            "headers": {k: str(v)[:512] for k, v in (payload.get("headers") or {}).items()},
            "reported_by": "user_application",
        },
    )
    background.add_task(_notify, store, settings, token, event)
    return {"recorded": 1}
