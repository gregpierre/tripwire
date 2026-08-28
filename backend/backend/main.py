"""FastAPI application assembly.

The app can be built in three shapes, chosen with `TRIPWIRE_APP_MODE`:

  * `listener`   — only the public trigger endpoints. This is what faces the
                   internet, and its IAM role only needs to read tokens and
                   write events.
  * `management` — only the authenticated dashboard API.
  * `all`        — both, for local development and small self-hosted installs.

Splitting them is not decoration: the listener is the component an attacker
can reach, so the deployed listener Lambda should not carry the code paths
that can delete a token or read an alert channel's webhook URL.
"""

from __future__ import annotations

import logging
import os
import time

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import get_settings

logging.basicConfig(
    level=os.environ.get("TRIPWIRE_LOG_LEVEL", "INFO"),
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
log = logging.getLogger("tripwire")

APP_MODE = os.environ.get("TRIPWIRE_APP_MODE", "all").lower()


def create_app(mode: str = APP_MODE) -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="TripWire",
        version="0.1.0",
        description="Honeytoken generation, trigger detection and alerting.",
        # The listener deployment publishes no schema at all: an OpenAPI doc
        # on the attacker-facing host would enumerate every listener path.
        docs_url="/docs" if mode != "listener" else None,
        redoc_url=None,
        openapi_url="/openapi.json" if mode != "listener" else None,
    )

    if mode in ("all", "management"):
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origins,
            allow_credentials=False,  # we use bearer tokens, not cookies
            allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
            allow_headers=["Authorization", "Content-Type"],
            max_age=600,
        )
        from .api.management import router as management_router

        app.include_router(management_router)

    if mode in ("all", "listener"):
        from .api.listeners import router as listener_router

        app.include_router(listener_router)

    @app.middleware("http")
    async def security_headers(request: Request, call_next):
        started = time.time()
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Frame-Options"] = "DENY"
        # Nothing we serve is meant to be embedded or scripted.
        response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
        if settings.is_prod:
            response.headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains"
        # Deliberately not a Server header: less for a scanner to fingerprint.
        if "server" in response.headers:
            del response.headers["server"]
        log.debug("%s %s -> %s in %.1fms", request.method, request.url.path,
                  response.status_code, (time.time() - started) * 1000)
        return response

    @app.exception_handler(Exception)
    async def unhandled(request: Request, exc: Exception) -> JSONResponse:
        # Stack traces go to CloudWatch, never to the client.
        log.exception("unhandled error on %s %s", request.method, request.url.path)
        return JSONResponse(status_code=500, content={"detail": "internal error"})

    @app.get("/healthz", include_in_schema=False)
    async def healthz() -> dict:
        return {"ok": True, "mode": mode, "env": settings.env}

    return app


app = create_app()
