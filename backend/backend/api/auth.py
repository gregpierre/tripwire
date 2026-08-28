"""Management-API authentication.

The dashboard (Person B) signs in with Cognito and sends the resulting JWT as
a bearer token; we verify it against the pool's JWKS. Before Cognito exists —
and for local development — a static `TRIPWIRE_DEV_API_TOKEN` stands in. That
fallback is refused outright when `TRIPWIRE_ENV=prod` (see config.validate),
so it can't survive to production by accident.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass
from typing import Any, Dict, Optional

from fastapi import Depends, Header, HTTPException, status

from ..config import Settings, get_settings


@dataclass
class Principal:
    owner_id: str
    email: Optional[str] = None
    source: str = "cognito"


class _JWKSCache:
    """JWKS rotates rarely; refetching per request would add a round trip to
    every dashboard call and hand Cognito a way to rate-limit us."""

    def __init__(self, ttl_s: int = 3600):
        self._ttl = ttl_s
        self._lock = threading.Lock()
        self._keys: Optional[Dict[str, Any]] = None
        self._fetched_at = 0.0

    def get(self, url: str) -> Dict[str, Any]:
        with self._lock:
            if self._keys is not None and time.time() - self._fetched_at < self._ttl:
                return self._keys
        import requests

        resp = requests.get(url, timeout=5)
        resp.raise_for_status()
        keys = resp.json()
        with self._lock:
            self._keys = keys
            self._fetched_at = time.time()
        return keys

    def clear(self) -> None:
        with self._lock:
            self._keys = None


_jwks = _JWKSCache()


def _issuer(settings: Settings) -> str:
    return "https://cognito-idp.{}.amazonaws.com/{}".format(
        settings.aws_region, settings.cognito_user_pool_id
    )


def verify_cognito_jwt(settings: Settings, token: str) -> Principal:
    import jwt
    from jwt import PyJWKClient  # noqa: F401  (imported for its side-effect deps)

    issuer = _issuer(settings)
    jwks = _jwks.get(issuer + "/.well-known/jwks.json")

    try:
        header = jwt.get_unverified_header(token)
    except Exception:
        raise _unauthorized("malformed token")

    key_data = next((k for k in jwks.get("keys", []) if k.get("kid") == header.get("kid")), None)
    if key_data is None:
        # Key rotation: refetch once before giving up.
        _jwks.clear()
        jwks = _jwks.get(issuer + "/.well-known/jwks.json")
        key_data = next((k for k in jwks.get("keys", []) if k.get("kid") == header.get("kid")), None)
    if key_data is None:
        raise _unauthorized("unknown signing key")

    try:
        key = jwt.algorithms.RSAAlgorithm.from_jwk(key_data)
        claims = jwt.decode(
            token,
            key=key,
            algorithms=["RS256"],  # pinned: never let the token pick the algorithm
            issuer=issuer,
            options={"verify_aud": False},  # audience lives in different claims per token_use
        )
    except Exception as exc:
        raise _unauthorized("token rejected: {}".format(type(exc).__name__))

    token_use = claims.get("token_use")
    if token_use not in ("id", "access"):
        raise _unauthorized("unexpected token_use")
    if settings.cognito_client_id:
        audience = claims.get("aud") or claims.get("client_id")
        if audience != settings.cognito_client_id:
            raise _unauthorized("token was not issued for this application")

    sub = claims.get("sub")
    if not sub:
        raise _unauthorized("token has no subject")
    return Principal(owner_id=sub, email=claims.get("email"), source="cognito")


def _unauthorized(detail: str) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


async def get_principal(
    authorization: Optional[str] = Header(default=None),
    settings: Settings = Depends(get_settings),
) -> Principal:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise _unauthorized("missing bearer token")
    token = authorization.split(" ", 1)[1].strip()

    if settings.cognito_user_pool_id:
        return verify_cognito_jwt(settings, token)

    if settings.dev_api_token:
        import hmac

        # Constant-time: this is a static shared secret, so a timing oracle
        # would be worth an attacker's while.
        if hmac.compare_digest(token, settings.dev_api_token):
            return Principal(owner_id=settings.dev_owner_id, source="dev-token")
        raise _unauthorized("invalid token")

    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail="No authentication configured: set TRIPWIRE_COGNITO_USER_POOL_ID or "
               "TRIPWIRE_DEV_API_TOKEN.",
    )
