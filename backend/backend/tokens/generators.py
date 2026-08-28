"""Honeytoken generation.

Two rules govern everything in here:

1. **The bait has to look real.** A fake AWS key that doesn't match
   `AKIA[A-Z2-7]{16}` is filtered out by the attacker's own tooling before a
   human ever looks at it, and the token never fires. Format fidelity is the
   whole product.
2. **The bait must be inert.** Nothing generated here grants access to
   anything. The "secret" halves are random strings that exist only so the
   pair is plausible; the detection happens when someone *tries to use* them.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
import string
from typing import Any, Dict, Optional, Tuple

from ..config import Settings
from ..models import Token, TokenType

# Base32 minus 0/1/8/9 — the alphabet AWS actually uses for key ids.
_AWS_ID_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
_AWS_SECRET_ALPHABET = string.ascii_letters + string.digits + "+/"
_KEY_ALPHABET = string.ascii_lowercase + string.digits

# Trigger keys end up in URLs, DNS labels and email local parts, so they are
# lowercase alnum only. 24 chars of that is ~124 bits — not enumerable.
TRIGGER_KEY_LEN = 24


def new_trigger_key(length: int = TRIGGER_KEY_LEN) -> str:
    return "".join(secrets.choice(_KEY_ALPHABET) for _ in range(length))


def fake_aws_access_key_id() -> str:
    """AKIA + 16 base32 chars, same shape as a real long-lived IAM key."""
    return "AKIA" + "".join(secrets.choice(_AWS_ID_ALPHABET) for _ in range(16))


def fake_aws_secret() -> str:
    """40 chars of base64 alphabet, same shape as a real secret access key."""
    return "".join(secrets.choice(_AWS_SECRET_ALPHABET) for _ in range(40))


def fake_api_key(prefix: str = "sk_live") -> str:
    return "{}_{}".format(prefix, secrets.token_urlsafe(24).replace("-", "").replace("_", "")[:32])


def ingest_secret(signing_key: str, token_id: str) -> str:
    """Per-token HMAC secret for the `fake_endpoint` webhook.

    Derived rather than stored so the user's own app can be given a secret
    without us keeping a second copy of it anywhere.
    """
    return hmac.new(
        signing_key.encode(), ("ingest:" + token_id).encode(), hashlib.sha256
    ).hexdigest()


def canary_url(settings: Settings, trigger_key: str, suffix: str = "") -> str:
    return "{}/t/{}{}".format(settings.listener_base_url, trigger_key, suffix)


def honey_email(settings: Settings, trigger_key: str, label: str = "svc") -> str:
    return "{}.{}@{}".format(label, trigger_key, settings.canary_domain)


def dns_hostname(settings: Settings, trigger_key: str) -> str:
    return "{}.dns.{}".format(trigger_key, settings.canary_domain)


def generate(
    settings: Settings,
    owner_id: str,
    token_type: TokenType,
    name: str,
    description: str = "",
    placement: str = "",
    options: Optional[Dict[str, Any]] = None,
) -> Token:
    """Build a fully-populated, unsaved Token of the requested type."""
    options = options or {}
    trigger_key = new_trigger_key()
    token = Token(
        owner_id=owner_id,
        type=token_type,
        name=name,
        description=description,
        placement=placement,
        trigger_key=trigger_key,
    )
    builder = _BUILDERS.get(token_type)
    if builder is None:
        raise ValueError("unsupported token type: {}".format(token_type))
    artifacts, hint = builder(settings, token, options)
    artifacts["deploy_hint"] = hint
    token.artifacts = artifacts
    return token


# --- per-type builders ----------------------------------------------------
# Each returns (artifacts, one-line deploy hint). The long-form "how to plant
# this" guide per type lives in the dashboard docs.

def aws_credentials_file(key_id: str, secret: str, region: str) -> str:
    return (
        "[default]\n"
        "aws_access_key_id = {}\n"
        "aws_secret_access_key = {}\n"
        "region = {}\n"
    ).format(key_id, secret, region)


def _b_aws(settings: Settings, token: Token, opts: Dict[str, Any]) -> Tuple[Dict[str, Any], str]:
    """Generate the *simulated* pair.

    In live mode the API replaces these with a real, permission-less IAM key
    immediately after generation (see tokens/aws_canary.py) — the two paths
    are kept apart so token generation stays a pure function with no AWS calls
    in it, which is what makes it testable.
    """
    key_id = fake_aws_access_key_id()
    secret = fake_aws_secret()
    region = opts.get("region", "us-east-1")
    # The access key id *is* the lookup key: CloudTrail reports it verbatim in
    # userIdentity.accessKeyId, so that is what we index on.
    token.trigger_key = key_id
    return (
        {
            "aws_access_key_id": key_id,
            "aws_secret_access_key": secret,
            "region": region,
            "credentials_file": aws_credentials_file(key_id, secret, region),
            "mode": "simulated",
            "detection": "cloudtrail",
        },
        "Drop into ~/.aws/credentials, a CI secret, or a committed config file. "
        "NOTE: this is a simulated key — it looks right but AWS has never heard of it, "
        "so nothing will ever fire. Set TRIPWIRE_AWS_TOKEN_MODE=live (docs/CLOUDTRAIL.md) "
        "to get a real, permission-less key that CloudTrail can actually see being used.",
    )


def _b_api_key(settings: Settings, token: Token, opts: Dict[str, Any]) -> Tuple[Dict[str, Any], str]:
    key = fake_api_key(opts.get("prefix", "sk_live"))
    token.trigger_key = key
    return (
        {
            "api_key": key,
            "api_base_url": "{}/v1".format(settings.listener_base_url),
            "example": "curl -H 'Authorization: Bearer {}' {}/v1/account".format(
                key, settings.listener_base_url
            ),
        },
        "Plant in a .env, a client config, or a repo. The listener accepts this key "
        "at /v1/* and answers plausibly, so the attacker believes it worked.",
    )


def _b_canary_url(settings: Settings, token: Token, opts: Dict[str, Any]) -> Tuple[Dict[str, Any], str]:
    return (
        {"url": canary_url(settings, token.trigger_key)},
        "Any GET on this URL fires the token. Put it where only a snoop would find it: "
        "a bookmark, a Jira ticket, an internal wiki page, a robots.txt Disallow entry.",
    )


def _b_web_bug(settings: Settings, token: Token, opts: Dict[str, Any]) -> Tuple[Dict[str, Any], str]:
    url = canary_url(settings, token.trigger_key, ".png")
    return (
        {
            "image_url": url,
            "html_snippet": '<img src="{}" width="1" height="1" alt="" />'.format(url),
        },
        "Embed in an email body or an HTML/Office document. Fires when the document is "
        "opened somewhere that loads remote images.",
    )


def _b_decoy_file(settings: Settings, token: Token, opts: Dict[str, Any]) -> Tuple[Dict[str, Any], str]:
    from .decoys import DECOY_FORMATS, build_decoy

    fmt = opts.get("format", "passwords_txt")
    if fmt not in DECOY_FORMATS:
        raise ValueError("unknown decoy format: {}".format(fmt))
    filename, content, content_type = build_decoy(settings, token.trigger_key, fmt, opts)
    return (
        {
            "format": fmt,
            "filename": filename,
            "content_type": content_type,
            # Stored verbatim so every download of this token is byte-identical.
            # Re-generating on download would hand you two different files with
            # the same token id — and no way to tell which one you planted where.
            "content": content,
            "preview": content[:2000],
            "download_url": "{}/api/tokens/{}/download".format(
                settings.listener_base_url, token.token_id
            ),
        },
        DECOY_FORMATS[fmt]["hint"],
    )


def _b_db_row(settings: Settings, token: Token, opts: Dict[str, Any]) -> Tuple[Dict[str, Any], str]:
    table = opts.get("table", "users")
    email = honey_email(settings, token.trigger_key, opts.get("label", "l.chen"))
    url = canary_url(settings, token.trigger_key)
    # A bcrypt-shaped string: whatever cracks the dump will happily try this one.
    pw_hash = "$2b$12$" + secrets.token_urlsafe(40).replace("-", "").replace("_", "")[:53]
    return (
        {
            "table": table,
            "email": email,
            "password_hash": pw_hash,
            "profile_url": url,
            "sql": (
                "INSERT INTO {} (email, password_hash, full_name, profile_url, created_at)\n"
                "VALUES ('{}', '{}', 'Lian Chen', '{}', NOW());"
            ).format(table, email, pw_hash, url),
        },
        "Insert into a production table that would be dumped whole. Fires when someone "
        "mails the address or opens the profile URL out of a stolen dump.",
    )


def _b_honey_email(settings: Settings, token: Token, opts: Dict[str, Any]) -> Tuple[Dict[str, Any], str]:
    address = honey_email(settings, token.trigger_key, opts.get("label", "invoices"))
    return (
        {"email_address": address},
        "Put in a contact list, a mailing list, or an inbox rule. Any inbound mail to it "
        "fires the token (requires the SES receipt rule from infra/terraform).",
    )


def _b_dns(settings: Settings, token: Token, opts: Dict[str, Any]) -> Tuple[Dict[str, Any], str]:
    host = dns_hostname(settings, token.trigger_key)
    return (
        {"hostname": host, "detection": "dns"},
        "Reference this hostname somewhere an attacker's tooling will resolve it — a "
        "config file, an internal DNS entry, a UNC path. Resolution alone fires it, so "
        "it works even when egress HTTP is blocked.",
    )


def _b_fake_endpoint(settings: Settings, token: Token, opts: Dict[str, Any]) -> Tuple[Dict[str, Any], str]:
    path = opts.get("path", "/admin/backup.zip")
    secret = ingest_secret(settings.signing_key, token.token_id)
    return (
        {
            "path": path,
            "ingest_url": "{}/ingest/webhook/{}".format(settings.listener_base_url, token.token_id),
            "ingest_secret": secret,
            "signature_header": "X-TripWire-Signature",
        },
        "Add this path to your own app as a route that returns a plausible 404/403 and "
        "POSTs the request details to the ingest URL. Sign the body with the secret.",
    )


_BUILDERS = {
    TokenType.AWS_KEYS: _b_aws,
    TokenType.API_KEY: _b_api_key,
    TokenType.CANARY_URL: _b_canary_url,
    TokenType.WEB_BUG: _b_web_bug,
    TokenType.DECOY_FILE: _b_decoy_file,
    TokenType.DB_ROW: _b_db_row,
    TokenType.HONEY_EMAIL: _b_honey_email,
    TokenType.DNS_TOKEN: _b_dns,
    TokenType.FAKE_ENDPOINT: _b_fake_endpoint,
}
