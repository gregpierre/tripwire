"""AWS Lambda entrypoint.

Mangum adapts the ASGI app to Lambda's event/context signature, so the same
code runs under `uvicorn` locally and behind API Gateway in production —
there is no separate "serverless version" to drift out of sync.

`lifespan="off"` because Lambda freezes the container between invocations and
startup/shutdown hooks don't map onto that cleanly. Background tasks still run
before the response is returned to API Gateway.
"""

from __future__ import annotations

from mangum import Mangum

from .main import create_app

handler = Mangum(create_app(), lifespan="off")
