"""Request/response models for the management API.

These are the contract Person B's dashboard codes against; docs/API.md is
generated from the same definitions via FastAPI's OpenAPI schema.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field, field_validator

from ..models import ChannelType, TokenType


class CreateTokenRequest(BaseModel):
    type: TokenType
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=2000)
    placement: str = Field(default="", max_length=500)
    options: Dict[str, Any] = Field(default_factory=dict)
    channel_ids: List[str] = Field(default_factory=list)
    ignore_sources: List[str] = Field(default_factory=list)

    @field_validator("ignore_sources")
    @classmethod
    def _validate_cidrs(cls, value: List[str]) -> List[str]:
        import ipaddress

        for item in value:
            try:
                if "/" in item:
                    ipaddress.ip_network(item, strict=False)
                else:
                    ipaddress.ip_address(item)
            except ValueError:
                raise ValueError("not an IP address or CIDR: {}".format(item))
        return value


class UpdateTokenRequest(BaseModel):
    name: Optional[str] = Field(default=None, max_length=120)
    description: Optional[str] = Field(default=None, max_length=2000)
    placement: Optional[str] = Field(default=None, max_length=500)
    status: Optional[str] = None
    channel_ids: Optional[List[str]] = None
    ignore_sources: Optional[List[str]] = None


class CreateChannelRequest(BaseModel):
    type: ChannelType
    name: str = Field(min_length=1, max_length=120)
    config: Dict[str, Any] = Field(default_factory=dict)
    enabled: bool = True


class TokenResponse(BaseModel):
    token_id: str
    owner_id: str
    type: str
    name: str
    description: str
    placement: str
    status: str
    created_at: float
    last_triggered_at: Optional[float]
    trigger_count: int
    artifacts: Dict[str, Any]
    channel_ids: List[str]
    ignore_sources: List[str]


class EventResponse(BaseModel):
    event_id: str
    token_id: str
    token_type: str
    vector: str
    ts: float
    source_ip: Optional[str]
    user_agent: Optional[str]
    geo: Dict[str, Any]
    classification: str
    severity: int
    reasons: List[str]
    evidence: Dict[str, Any]
    alerted: bool
    suppression_reason: Optional[str]
