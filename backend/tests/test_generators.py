from __future__ import annotations

import re

from backend.models import TokenType
from backend.tokens.decoys import DECOY_FORMATS
from backend.tokens.generators import generate, new_trigger_key

AWS_KEY_RE = re.compile(r"^AKIA[A-Z2-7]{16}$")


def test_aws_key_matches_real_format(settings):
    token = generate(settings, "o", TokenType.AWS_KEYS, "prod break-glass")
    key_id = token.artifacts["aws_access_key_id"]
    # If this doesn't match, the attacker's own secret scanner filters the bait
    # out before a human sees it and the token never fires.
    assert AWS_KEY_RE.match(key_id)
    assert len(token.artifacts["aws_secret_access_key"]) == 40
    # The key id is the lookup key: it's what CloudTrail reports back to us.
    assert token.trigger_key == key_id
    assert key_id in token.artifacts["credentials_file"]


def test_trigger_keys_are_unique_and_url_safe():
    keys = {new_trigger_key() for _ in range(2000)}
    assert len(keys) == 2000
    assert all(re.match(r"^[a-z0-9]{24}$", k) for k in keys)


def test_every_token_type_generates(settings):
    for token_type in TokenType:
        opts = {"format": "passwords_txt"} if token_type == TokenType.DECOY_FILE else {}
        token = generate(settings, "o", token_type, "t", options=opts)
        assert token.trigger_key
        assert token.artifacts.get("deploy_hint")


def test_every_decoy_format_embeds_its_canary(settings):
    for fmt in DECOY_FORMATS:
        token = generate(settings, "o", TokenType.DECOY_FILE, "f", options={"format": fmt})
        content = token.artifacts["content"]
        assert token.trigger_key in content, "{} has no way to fire".format(fmt)
        assert token.artifacts["filename"]


def test_decoy_content_is_stable_for_a_token(settings):
    token = generate(settings, "o", TokenType.DECOY_FILE, "f", options={"format": "passwords_txt"})
    assert token.artifacts["content"].startswith(token.artifacts["preview"][:100])


def test_unknown_decoy_format_is_rejected(settings):
    import pytest

    with pytest.raises(ValueError):
        generate(settings, "o", TokenType.DECOY_FILE, "f", options={"format": "nope"})


def test_honey_email_and_dns_use_the_canary_domain(settings):
    email_token = generate(settings, "o", TokenType.HONEY_EMAIL, "invoices")
    assert email_token.artifacts["email_address"].endswith("@mail.example.com")
    dns_token = generate(settings, "o", TokenType.DNS_TOKEN, "dns")
    assert dns_token.artifacts["hostname"].endswith(".dns.mail.example.com")
