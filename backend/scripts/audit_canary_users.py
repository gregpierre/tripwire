#!/usr/bin/env python3
"""Find orphaned canary IAM users.

Live-mode AWS tokens create a real IAM user per token. Deleting a token
deletes the user, but deletion is best-effort by design (a token the user
asked to remove should vanish from the dashboard even if IAM is unavailable),
so users can be left behind. Left-behind credentials in a honeypot account are
not dangerous — they can do nothing — but they are clutter that makes a real
compromise harder to spot, so this reconciles the two lists.

    python3 scripts/audit_canary_users.py            # report
    python3 scripts/audit_canary_users.py --delete   # report and clean up
"""

from __future__ import annotations

import argparse
import sys

sys.path.insert(0, __file__.rsplit("/scripts/", 1)[0])

from backend.config import get_settings  # noqa: E402
from backend.storage import get_store  # noqa: E402
from backend.tokens.aws_canary import CANARY_PATH  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--delete", action="store_true", help="delete the orphans found")
    args = parser.parse_args()

    import boto3

    settings = get_settings()
    store = get_store()
    iam = boto3.client("iam", region_name=settings.aws_region)

    orphans = []
    paginator = iam.get_paginator("list_users")
    for page in paginator.paginate(PathPrefix=CANARY_PATH):
        for user in page["Users"]:
            tags = {t["Key"]: t["Value"] for t in
                    iam.list_user_tags(UserName=user["UserName"]).get("Tags", [])}
            token_id = tags.get("tripwire:token_id")
            if token_id and store.get_token(token_id) is not None:
                continue
            orphans.append((user["UserName"], token_id or "(untagged)"))

    if not orphans:
        print("No orphaned canary users.")
        return 0

    print("{} orphaned canary user(s):".format(len(orphans)))
    for name, token_id in orphans:
        print("  {}  token={}".format(name, token_id))

    if not args.delete:
        print("\nRe-run with --delete to remove them.")
        return 1

    for name, _ in orphans:
        for key in iam.list_access_keys(UserName=name).get("AccessKeyMetadata", []):
            iam.delete_access_key(UserName=name, AccessKeyId=key["AccessKeyId"])
        iam.delete_user(UserName=name)
        print("deleted {}".format(name))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
