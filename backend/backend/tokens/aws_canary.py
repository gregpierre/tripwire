"""Real IAM canary credentials.

A hard truth about AWS honeytokens that most write-ups skip: a *made-up*
`AKIA...` key never appears in anybody's CloudTrail. AWS rejects it at the
global auth layer with `InvalidClientTokenId` before it is ever associated
with an account, so there is no account to log it. A fake key that merely
*looks* real is bait with no tripwire attached.

To actually detect use, the key has to be a real credential belonging to a
real IAM user in an account you control — one that can do nothing at all. Then
any attempt to use it is authenticated, lands in that account's CloudTrail,
and fails on authorization instead of authentication.

So this module provisions, per token:

  * an IAM user under the path `/tripwire-canary/`,
  * with a permissions boundary that denies every action, so the credential is
    inert even if AWS's own defaults change underneath us,
  * and one access key, whose secret we hand back exactly once.

The IAM permissions that let the management Lambda do this are themselves
constrained (see `infra/terraform/iam_canary.tf`): it may only touch users
under that path, and only ones carrying the deny-all boundary. It cannot
create a user with real permissions even if the code asks it to.

`TRIPWIRE_AWS_TOKEN_MODE=simulated` skips all of this and generates a
plausible-looking string instead — fine for demos and for the DNS/HTTP token
types, useless for real detection. The dashboard is told which mode a token
was created in so it can say so out loud.
"""

from __future__ import annotations

import logging
from typing import Any, Dict, Optional

from ..config import Settings
from ..models import Token

log = logging.getLogger("tripwire.aws_canary")

CANARY_PATH = "/tripwire-canary/"


class ProvisioningError(RuntimeError):
    pass


def _iam(settings: Settings):
    import boto3

    return boto3.client("iam", region_name=settings.aws_region)


def _user_name(token: Token) -> str:
    # IAM user names are limited to 64 chars; ours are well inside that.
    return "canary-{}".format(token.token_id.replace("tkn_", ""))


def provision(settings: Settings, token: Token, client: Any = None) -> Dict[str, Any]:
    """Create the IAM user and access key for `token`.

    Returns the artifacts to merge onto the token. Raises `ProvisioningError`
    on failure, having cleaned up whatever it managed to create — a half-made
    canary is worse than none, because it looks armed on the dashboard.
    """
    client = client or _iam(settings)
    name = _user_name(token)
    created_user = False

    try:
        client.create_user(
            UserName=name,
            Path=CANARY_PATH,
            PermissionsBoundary=settings.canary_boundary_arn,
            Tags=[
                {"Key": "tripwire:token_id", "Value": token.token_id},
                {"Key": "tripwire:owner_id", "Value": token.owner_id},
                {"Key": "tripwire:purpose", "Value": "honeytoken"},
            ],
        )
        created_user = True
        key = client.create_access_key(UserName=name)["AccessKey"]
    except Exception as exc:
        if created_user:
            _best_effort_delete(client, name)
        raise ProvisioningError(
            "could not provision canary IAM credentials: {}".format(exc)
        ) from exc

    return {
        "aws_access_key_id": key["AccessKeyId"],
        "aws_secret_access_key": key["SecretAccessKey"],
        "iam_user_name": name,
        "mode": "live",
        "detection": "cloudtrail",
    }


def deprovision(settings: Settings, token: Token, client: Any = None) -> None:
    """Delete the IAM user behind a token. Best effort: a token the user asked
    to delete should disappear from the dashboard even if IAM is having a bad
    day, so this logs and moves on rather than blocking the delete."""
    artifacts = token.artifacts or {}
    if artifacts.get("mode") != "live":
        return
    name = artifacts.get("iam_user_name")
    if not name:
        return
    _best_effort_delete(client or _iam(settings), name)


def _best_effort_delete(client: Any, name: str) -> None:
    try:
        for key in client.list_access_keys(UserName=name).get("AccessKeyMetadata", []):
            client.delete_access_key(UserName=name, AccessKeyId=key["AccessKeyId"])
        client.delete_user(UserName=name)
    except Exception:
        # Orphaned canary users are caught by the audit script in scripts/.
        log.exception("failed to clean up canary IAM user %s", name)
