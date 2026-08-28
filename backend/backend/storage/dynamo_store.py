"""DynamoDB single-table store for the serverless deployment.

Layout (one table, one GSI):

    item        pk                    sk                       gsi1pk          gsi1sk
    ---------------------------------------------------------------------------------------
    token       TOKEN#<token_id>      #META                    OWNER#<owner>   TOKEN#<ts>#<id>
    trig ptr    TRIG#<trigger_key>    #PTR                     -               -
    event       TOKEN#<token_id>      EVT#<ts>#<event_id>      OWNER#<owner>   EVT#<ts>#<event_id>
    channel     CH#<channel_id>       #META                    OWNER#<owner>   CH#<ts>#<id>
    state       STATE#<key>           #                        -               -

Events live under their token's partition so the per-token feed is a single
query, and are mirrored into GSI1 under the owner so the dashboard's global
feed is also a single query. `ts` is zero-padded so the string sort key sorts
chronologically.
"""

from __future__ import annotations

import json
import time
from typing import Any, Dict, List, Optional

from ..models import AlertChannel, Token, TriggerEvent
from .base import Store

# 15 chars covers epoch seconds well past the year 33000 with ms precision.
_TS_FMT = "{:015.3f}"


def _ts_key(ts: float) -> str:
    return _TS_FMT.format(ts)


class DynamoStore(Store):
    def __init__(self, table_name: str, region: str, client: Any = None):
        if client is None:
            import boto3  # imported lazily so local dev needs no AWS SDK config

            client = boto3.client("dynamodb", region_name=region)
        self._c = client
        self._table = table_name

    # --- marshalling ------------------------------------------------------
    @staticmethod
    def _item(pk: str, sk: str, body: Dict[str, Any], gsi1pk: Optional[str] = None,
              gsi1sk: Optional[str] = None, ttl: Optional[float] = None) -> Dict[str, Any]:
        item = {"pk": {"S": pk}, "sk": {"S": sk}, "body": {"S": json.dumps(body)}}
        if gsi1pk and gsi1sk:
            item["gsi1pk"] = {"S": gsi1pk}
            item["gsi1sk"] = {"S": gsi1sk}
        if ttl is not None:
            item["ttl"] = {"N": str(int(ttl))}
        return item

    @staticmethod
    def _body(item: Dict[str, Any]) -> Dict[str, Any]:
        return json.loads(item["body"]["S"])

    def _get(self, pk: str, sk: str) -> Optional[Dict[str, Any]]:
        resp = self._c.get_item(
            TableName=self._table,
            Key={"pk": {"S": pk}, "sk": {"S": sk}},
            ConsistentRead=True,
        )
        return resp.get("Item")

    # --- tokens -----------------------------------------------------------
    def put_token(self, token: Token) -> None:
        body = token.to_dict()
        self._c.put_item(
            TableName=self._table,
            Item=self._item(
                "TOKEN#" + token.token_id, "#META", body,
                "OWNER#" + token.owner_id,
                "TOKEN#{}#{}".format(_ts_key(token.created_at), token.token_id),
            ),
        )
        # Pointer item: the listener resolves bait -> token with one GetItem.
        self._c.put_item(
            TableName=self._table,
            Item=self._item("TRIG#" + token.trigger_key, "#PTR", {"token_id": token.token_id}),
        )

    def get_token(self, token_id: str) -> Optional[Token]:
        item = self._get("TOKEN#" + token_id, "#META")
        return Token.from_dict(self._body(item)) if item else None

    def get_token_by_trigger_key(self, trigger_key: str) -> Optional[Token]:
        ptr = self._get("TRIG#" + trigger_key, "#PTR")
        if not ptr:
            return None
        return self.get_token(self._body(ptr)["token_id"])

    def list_tokens(self, owner_id: str, limit: int = 100) -> List[Token]:
        resp = self._c.query(
            TableName=self._table,
            IndexName="gsi1",
            KeyConditionExpression="gsi1pk = :p AND begins_with(gsi1sk, :s)",
            ExpressionAttributeValues={":p": {"S": "OWNER#" + owner_id}, ":s": {"S": "TOKEN#"}},
            ScanIndexForward=False,
            Limit=limit,
        )
        return [Token.from_dict(self._body(i)) for i in resp.get("Items", [])]

    def delete_token(self, token_id: str) -> None:
        token = self.get_token(token_id)
        if token is None:
            return
        self._c.delete_item(
            TableName=self._table,
            Key={"pk": {"S": "TRIG#" + token.trigger_key}, "sk": {"S": "#PTR"}},
        )
        # Events share the token's partition, so drop them with it.
        resp = self._c.query(
            TableName=self._table,
            KeyConditionExpression="pk = :p",
            ExpressionAttributeValues={":p": {"S": "TOKEN#" + token_id}},
        )
        for item in resp.get("Items", []):
            self._c.delete_item(
                TableName=self._table,
                Key={"pk": item["pk"], "sk": item["sk"]},
            )

    # --- events -----------------------------------------------------------
    def put_event(self, event: TriggerEvent) -> None:
        sk = "EVT#{}#{}".format(_ts_key(event.ts), event.event_id)
        self._c.put_item(
            TableName=self._table,
            Item=self._item(
                "TOKEN#" + event.token_id, sk, event.to_dict(),
                "OWNER#" + event.owner_id, sk,
            ),
        )

    def list_events(
        self,
        owner_id: str,
        token_id: Optional[str] = None,
        since: Optional[float] = None,
        limit: int = 200,
    ) -> List[TriggerEvent]:
        low = "EVT#" + (_ts_key(since) if since is not None else "")
        if token_id:
            kwargs = dict(
                KeyConditionExpression="pk = :p AND sk BETWEEN :lo AND :hi",
                ExpressionAttributeValues={
                    ":p": {"S": "TOKEN#" + token_id},
                    ":lo": {"S": low},
                    ":hi": {"S": "EVT$"},  # '$' > '#', so this is "all EVT# keys"
                },
            )
        else:
            kwargs = dict(
                IndexName="gsi1",
                KeyConditionExpression="gsi1pk = :p AND gsi1sk BETWEEN :lo AND :hi",
                ExpressionAttributeValues={
                    ":p": {"S": "OWNER#" + owner_id},
                    ":lo": {"S": low},
                    ":hi": {"S": "EVT$"},
                },
            )
        resp = self._c.query(
            TableName=self._table, ScanIndexForward=False, Limit=limit, **kwargs
        )
        events = [TriggerEvent.from_dict(self._body(i)) for i in resp.get("Items", [])]
        # The per-token query is not owner-scoped by the key, so enforce it here
        # too: authorization must not depend on the caller passing a token id
        # they were already supposed to own.
        return [e for e in events if e.owner_id == owner_id]

    # --- channels ---------------------------------------------------------
    def put_channel(self, channel: AlertChannel) -> None:
        self._c.put_item(
            TableName=self._table,
            Item=self._item(
                "CH#" + channel.channel_id, "#META", channel.to_dict(),
                "OWNER#" + channel.owner_id,
                "CH#{}#{}".format(_ts_key(channel.created_at), channel.channel_id),
            ),
        )

    def get_channel(self, channel_id: str) -> Optional[AlertChannel]:
        item = self._get("CH#" + channel_id, "#META")
        return AlertChannel.from_dict(self._body(item)) if item else None

    def list_channels(self, owner_id: str) -> List[AlertChannel]:
        resp = self._c.query(
            TableName=self._table,
            IndexName="gsi1",
            KeyConditionExpression="gsi1pk = :p AND begins_with(gsi1sk, :s)",
            ExpressionAttributeValues={":p": {"S": "OWNER#" + owner_id}, ":s": {"S": "CH#"}},
        )
        return [AlertChannel.from_dict(self._body(i)) for i in resp.get("Items", [])]

    def delete_channel(self, channel_id: str) -> None:
        self._c.delete_item(
            TableName=self._table,
            Key={"pk": {"S": "CH#" + channel_id}, "sk": {"S": "#META"}},
        )

    # --- state ------------------------------------------------------------
    def get_state(self, key: str) -> Optional[str]:
        item = self._get("STATE#" + key, "#")
        if not item:
            return None
        # DynamoDB TTL deletion lags by up to ~48h, so honour it in the read.
        ttl = item.get("ttl")
        if ttl is not None and float(ttl["N"]) < time.time():
            return None
        return self._body(item).get("v")

    def set_state(self, key: str, value: str, ttl_s: Optional[int] = None) -> None:
        self._c.put_item(
            TableName=self._table,
            Item=self._item("STATE#" + key, "#", {"v": value},
                            ttl=time.time() + ttl_s if ttl_s else None),
        )

    def claim_once(self, key: str, ttl_s: int) -> bool:
        now = time.time()
        try:
            self._c.put_item(
                TableName=self._table,
                Item=self._item("STATE#" + key, "#", {"v": str(now)}, ttl=now + ttl_s),
                ConditionExpression="attribute_not_exists(pk) OR #t < :now",
                ExpressionAttributeNames={"#t": "ttl"},
                ExpressionAttributeValues={":now": {"N": str(int(now))}},
            )
            return True
        except Exception as exc:  # botocore builds this class dynamically
            if exc.__class__.__name__ == "ConditionalCheckFailedException":
                return False
            raise
