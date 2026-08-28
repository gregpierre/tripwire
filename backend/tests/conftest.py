from __future__ import annotations

import os
import tempfile

import pytest

# Set before any backend import so config picks these up.
os.environ.setdefault("TRIPWIRE_ENV", "test")
os.environ.setdefault("TRIPWIRE_DEV_API_TOKEN", "test-token")
os.environ.setdefault("TRIPWIRE_DEV_OWNER_ID", "owner-a")
os.environ.setdefault("TRIPWIRE_SIGNING_KEY", "test-signing-key-do-not-use-anywhere-real")
os.environ.setdefault("TRIPWIRE_LISTENER_BASE_URL", "https://alerts.example.com")
os.environ.setdefault("TRIPWIRE_CANARY_DOMAIN", "mail.example.com")
os.environ.setdefault("TRIPWIRE_GEOIP_PROVIDER", "none")

from backend import config as config_module  # noqa: E402
from backend.storage import set_store  # noqa: E402
from backend.storage.sqlite_store import SQLiteStore  # noqa: E402

AUTH = {"Authorization": "Bearer test-token"}
OWNER = "owner-a"


@pytest.fixture
def settings():
    config_module.reset_settings()
    return config_module.get_settings()


@pytest.fixture
def store(tmp_path):
    s = SQLiteStore(str(tmp_path / "test.db"))
    set_store(s)
    yield s
    set_store(None)
    s.close()


@pytest.fixture
def client(store, settings):
    from fastapi.testclient import TestClient

    from backend.main import create_app
    from backend.api import listeners

    # Fresh limiter per test so ordering can't starve a later case.
    listeners._limiter = listeners.RateLimiter(capacity=1000, refill_per_s=100)
    with TestClient(create_app("all")) as c:
        yield c


class RecordingChannel:
    """Stand-in for a real sender: records what would have gone out."""

    def __init__(self):
        self.sent = []
        self.fail_times = 0

    def __call__(self, settings, channel, token, event, dashboard_url=""):
        if self.fail_times > 0:
            self.fail_times -= 1
            raise RuntimeError("simulated channel failure")
        self.sent.append((channel.channel_id, token.token_id, event.event_id))
