"""SQLite-backed store: local dev, and perfectly adequate for a self-hosted
single-instance deployment (this is a low-write workload by design — if your
honeytokens are firing at high QPS you have a much bigger problem).
"""

from __future__ import annotations

import json
import os
import sqlite3
import threading
import time
from typing import List, Optional

from ..models import AlertChannel, Token, TriggerEvent
from .base import Store

_SCHEMA = """
CREATE TABLE IF NOT EXISTS tokens (
    token_id     TEXT PRIMARY KEY,
    owner_id     TEXT NOT NULL,
    trigger_key  TEXT NOT NULL UNIQUE,
    created_at   REAL NOT NULL,
    body         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tokens_owner ON tokens(owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS events (
    event_id   TEXT PRIMARY KEY,
    owner_id   TEXT NOT NULL,
    token_id   TEXT NOT NULL,
    ts         REAL NOT NULL,
    body       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_owner ON events(owner_id, ts DESC);
CREATE INDEX IF NOT EXISTS idx_events_token ON events(token_id, ts DESC);

CREATE TABLE IF NOT EXISTS channels (
    channel_id TEXT PRIMARY KEY,
    owner_id   TEXT NOT NULL,
    created_at REAL NOT NULL,
    body       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_channels_owner ON channels(owner_id, created_at);

CREATE TABLE IF NOT EXISTS state (
    k          TEXT PRIMARY KEY,
    v          TEXT NOT NULL,
    expires_at REAL
);
"""


class SQLiteStore(Store):
    def __init__(self, path: str):
        self._path = path
        parent = os.path.dirname(os.path.abspath(path))
        if parent:
            os.makedirs(parent, exist_ok=True)
        # FastAPI serves requests from a thread pool; one connection guarded by
        # a lock is simpler than a pool and fast enough for this write volume.
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        with self._lock:
            self._conn.execute("PRAGMA journal_mode=WAL")
            self._conn.execute("PRAGMA foreign_keys=ON")
            self._conn.executescript(_SCHEMA)
            self._conn.commit()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    # --- tokens -----------------------------------------------------------
    def put_token(self, token: Token) -> None:
        with self._lock:
            self._conn.execute(
                "INSERT INTO tokens(token_id, owner_id, trigger_key, created_at, body) "
                "VALUES(?,?,?,?,?) ON CONFLICT(token_id) DO UPDATE SET "
                "trigger_key=excluded.trigger_key, body=excluded.body",
                (token.token_id, token.owner_id, token.trigger_key, token.created_at,
                 json.dumps(token.to_dict())),
            )
            self._conn.commit()

    def get_token(self, token_id: str) -> Optional[Token]:
        with self._lock:
            row = self._conn.execute(
                "SELECT body FROM tokens WHERE token_id=?", (token_id,)
            ).fetchone()
        return Token.from_dict(json.loads(row["body"])) if row else None

    def get_token_by_trigger_key(self, trigger_key: str) -> Optional[Token]:
        with self._lock:
            row = self._conn.execute(
                "SELECT body FROM tokens WHERE trigger_key=?", (trigger_key,)
            ).fetchone()
        return Token.from_dict(json.loads(row["body"])) if row else None

    def list_tokens(self, owner_id: str, limit: int = 100) -> List[Token]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT body FROM tokens WHERE owner_id=? ORDER BY created_at DESC LIMIT ?",
                (owner_id, limit),
            ).fetchall()
        return [Token.from_dict(json.loads(r["body"])) for r in rows]

    def delete_token(self, token_id: str) -> None:
        with self._lock:
            self._conn.execute("DELETE FROM tokens WHERE token_id=?", (token_id,))
            self._conn.execute("DELETE FROM events WHERE token_id=?", (token_id,))
            self._conn.commit()

    # --- events -----------------------------------------------------------
    def put_event(self, event: TriggerEvent) -> None:
        with self._lock:
            self._conn.execute(
                "INSERT OR REPLACE INTO events(event_id, owner_id, token_id, ts, body) VALUES(?,?,?,?,?)",
                (event.event_id, event.owner_id, event.token_id, event.ts,
                 json.dumps(event.to_dict())),
            )
            self._conn.commit()

    def list_events(
        self,
        owner_id: str,
        token_id: Optional[str] = None,
        since: Optional[float] = None,
        limit: int = 200,
    ) -> List[TriggerEvent]:
        sql = "SELECT body FROM events WHERE owner_id=?"
        args: List[object] = [owner_id]
        if token_id:
            sql += " AND token_id=?"
            args.append(token_id)
        if since is not None:
            sql += " AND ts>=?"
            args.append(since)
        sql += " ORDER BY ts DESC LIMIT ?"
        args.append(limit)
        with self._lock:
            rows = self._conn.execute(sql, args).fetchall()
        return [TriggerEvent.from_dict(json.loads(r["body"])) for r in rows]

    # --- channels ---------------------------------------------------------
    def put_channel(self, channel: AlertChannel) -> None:
        with self._lock:
            self._conn.execute(
                "INSERT INTO channels(channel_id, owner_id, created_at, body) VALUES(?,?,?,?) "
                "ON CONFLICT(channel_id) DO UPDATE SET body=excluded.body",
                (channel.channel_id, channel.owner_id, channel.created_at,
                 json.dumps(channel.to_dict())),
            )
            self._conn.commit()

    def get_channel(self, channel_id: str) -> Optional[AlertChannel]:
        with self._lock:
            row = self._conn.execute(
                "SELECT body FROM channels WHERE channel_id=?", (channel_id,)
            ).fetchone()
        return AlertChannel.from_dict(json.loads(row["body"])) if row else None

    def list_channels(self, owner_id: str) -> List[AlertChannel]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT body FROM channels WHERE owner_id=? ORDER BY created_at", (owner_id,)
            ).fetchall()
        return [AlertChannel.from_dict(json.loads(r["body"])) for r in rows]

    def delete_channel(self, channel_id: str) -> None:
        with self._lock:
            self._conn.execute("DELETE FROM channels WHERE channel_id=?", (channel_id,))
            self._conn.commit()

    # --- state ------------------------------------------------------------
    def get_state(self, key: str) -> Optional[str]:
        now = time.time()
        with self._lock:
            row = self._conn.execute(
                "SELECT v, expires_at FROM state WHERE k=?", (key,)
            ).fetchone()
        if not row:
            return None
        if row["expires_at"] is not None and row["expires_at"] < now:
            return None
        return row["v"]

    def set_state(self, key: str, value: str, ttl_s: Optional[int] = None) -> None:
        expires = time.time() + ttl_s if ttl_s else None
        with self._lock:
            self._conn.execute(
                "INSERT INTO state(k, v, expires_at) VALUES(?,?,?) "
                "ON CONFLICT(k) DO UPDATE SET v=excluded.v, expires_at=excluded.expires_at",
                (key, value, expires),
            )
            self._conn.commit()

    def claim_once(self, key: str, ttl_s: int) -> bool:
        now = time.time()
        with self._lock:
            # Single statement so two threads can't both see "absent".
            cur = self._conn.execute(
                "INSERT INTO state(k, v, expires_at) VALUES(?,?,?) "
                "ON CONFLICT(k) DO UPDATE SET v=excluded.v, expires_at=excluded.expires_at "
                "WHERE state.expires_at IS NOT NULL AND state.expires_at < ?",
                (key, str(now), now + ttl_s, now),
            )
            self._conn.commit()
            return cur.rowcount > 0
