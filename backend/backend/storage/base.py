"""Storage interface.

Two implementations ship: SQLite (local dev, single-box self-host) and
DynamoDB (the serverless deployment). Everything above this layer talks only
to `Store`, so the Lambda handler and the local uvicorn process run identical
detection code.
"""

from __future__ import annotations

import abc
from typing import List, Optional, Tuple

from ..models import AlertChannel, Token, TriggerEvent


class Store(abc.ABC):
    # --- tokens -----------------------------------------------------------
    @abc.abstractmethod
    def put_token(self, token: Token) -> None:
        ...

    @abc.abstractmethod
    def get_token(self, token_id: str) -> Optional[Token]:
        ...

    @abc.abstractmethod
    def get_token_by_trigger_key(self, trigger_key: str) -> Optional[Token]:
        """Resolve the value embedded in the bait itself (URL path segment,
        fake access key id, honey email local part) back to its token."""

    @abc.abstractmethod
    def list_tokens(self, owner_id: str, limit: int = 100) -> List[Token]:
        ...

    @abc.abstractmethod
    def delete_token(self, token_id: str) -> None:
        ...

    # --- events -----------------------------------------------------------
    @abc.abstractmethod
    def put_event(self, event: TriggerEvent) -> None:
        ...

    @abc.abstractmethod
    def list_events(
        self,
        owner_id: str,
        token_id: Optional[str] = None,
        since: Optional[float] = None,
        limit: int = 200,
    ) -> List[TriggerEvent]:
        """Newest first."""

    # --- alert channels ---------------------------------------------------
    @abc.abstractmethod
    def put_channel(self, channel: AlertChannel) -> None:
        ...

    @abc.abstractmethod
    def get_channel(self, channel_id: str) -> Optional[AlertChannel]:
        ...

    @abc.abstractmethod
    def list_channels(self, owner_id: str) -> List[AlertChannel]:
        ...

    @abc.abstractmethod
    def delete_channel(self, channel_id: str) -> None:
        ...

    # --- small mutable state (alert cooldowns, dedup marks) ---------------
    @abc.abstractmethod
    def get_state(self, key: str) -> Optional[str]:
        ...

    @abc.abstractmethod
    def set_state(self, key: str, value: str, ttl_s: Optional[int] = None) -> None:
        ...

    @abc.abstractmethod
    def claim_once(self, key: str, ttl_s: int) -> bool:
        """Atomic 'first writer wins' for `key`. Returns True to the caller
        that claimed it. Used so a retried Lambda invocation or a duplicate
        SNS delivery doesn't page twice for the same event."""
