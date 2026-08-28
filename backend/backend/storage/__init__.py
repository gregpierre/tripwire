"""Store factory. `TRIPWIRE_STORE` picks the backend."""

from __future__ import annotations

from typing import Optional

from ..config import Settings, get_settings
from .base import Store

_store: Optional[Store] = None


def build_store(settings: Optional[Settings] = None) -> Store:
    settings = settings or get_settings()
    if settings.store_backend == "dynamodb":
        from .dynamo_store import DynamoStore

        return DynamoStore(settings.dynamodb_table, settings.aws_region)
    if settings.store_backend == "sqlite":
        from .sqlite_store import SQLiteStore

        return SQLiteStore(settings.sqlite_path)
    raise RuntimeError("unknown TRIPWIRE_STORE: {}".format(settings.store_backend))


def get_store() -> Store:
    """Process-wide singleton. On Lambda this survives across invocations in a
    warm container, which is exactly what we want for the boto3 client."""
    global _store
    if _store is None:
        _store = build_store()
    return _store


def set_store(store: Optional[Store]) -> None:
    """Test hook."""
    global _store
    _store = store


__all__ = ["Store", "build_store", "get_store", "set_store"]
