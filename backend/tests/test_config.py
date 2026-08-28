"""Boot-time configuration guards.

These are the checks that stop a development shortcut from reaching
production, so they get tests of their own.
"""

from __future__ import annotations

import os

import pytest

from backend import config as config_module


def _settings(monkeypatch, **env):
    for key in list(os.environ):
        if key.startswith("TRIPWIRE_"):
            monkeypatch.delenv(key, raising=False)
    for key, value in env.items():
        monkeypatch.setenv(key, value)
    config_module.reset_settings()
    return config_module.Settings()


def test_dev_gets_an_ephemeral_signing_key(monkeypatch):
    s = _settings(monkeypatch, TRIPWIRE_ENV="dev")
    s.validate()
    assert len(s.signing_key) > 32


def test_prod_refuses_to_boot_without_a_signing_key(monkeypatch):
    s = _settings(monkeypatch, TRIPWIRE_ENV="prod", TRIPWIRE_COGNITO_USER_POOL_ID="p",
                  TRIPWIRE_LISTENER_BASE_URL="https://x.example.com")
    with pytest.raises(RuntimeError, match="SIGNING_KEY"):
        s.validate()


def test_prod_refuses_the_dev_token_backdoor(monkeypatch):
    s = _settings(monkeypatch, TRIPWIRE_ENV="prod", TRIPWIRE_SIGNING_KEY="k",
                  TRIPWIRE_COGNITO_USER_POOL_ID="p", TRIPWIRE_DEV_API_TOKEN="oops",
                  TRIPWIRE_LISTENER_BASE_URL="https://x.example.com")
    with pytest.raises(RuntimeError, match="DEV_API_TOKEN"):
        s.validate()


def test_prod_requires_cognito_and_https(monkeypatch):
    s = _settings(monkeypatch, TRIPWIRE_ENV="prod", TRIPWIRE_SIGNING_KEY="k",
                  TRIPWIRE_LISTENER_BASE_URL="https://x.example.com")
    with pytest.raises(RuntimeError, match="COGNITO"):
        s.validate()

    s = _settings(monkeypatch, TRIPWIRE_ENV="prod", TRIPWIRE_SIGNING_KEY="k",
                  TRIPWIRE_COGNITO_USER_POOL_ID="p",
                  TRIPWIRE_LISTENER_BASE_URL="http://x.example.com")
    with pytest.raises(RuntimeError, match="https"):
        s.validate()


def test_signing_key_is_loaded_from_ssm_when_pointed_at_one(monkeypatch):
    called = {}

    def fake_load(name, region):
        called["name"] = name
        return "key-from-ssm"

    monkeypatch.setattr(config_module, "_load_ssm_parameter", fake_load)
    s = _settings(monkeypatch, TRIPWIRE_ENV="prod", TRIPWIRE_COGNITO_USER_POOL_ID="p",
                  TRIPWIRE_LISTENER_BASE_URL="https://x.example.com",
                  TRIPWIRE_SIGNING_KEY_SSM_PARAM="/tripwire/signing-key")
    s.validate()
    assert s.signing_key == "key-from-ssm"
    assert called["name"] == "/tripwire/signing-key"


def test_listener_base_url_trailing_slash_is_stripped(monkeypatch):
    s = _settings(monkeypatch, TRIPWIRE_LISTENER_BASE_URL="https://x.example.com/")
    assert s.listener_base_url == "https://x.example.com"


def test_dotenv_never_overrides_the_real_environment(monkeypatch, tmp_path):
    """A .env that shipped inside a deployment package must not quietly beat
    the Lambda's own configuration."""
    env_file = tmp_path / ".env"
    env_file.write_text(
        "# a comment\n"
        "\n"
        'TRIPWIRE_CANARY_DOMAIN="from-file.example.com"\n'
        "TRIPWIRE_STORE=sqlite\n"
    )
    monkeypatch.setenv("TRIPWIRE_STORE", "dynamodb")
    monkeypatch.delenv("TRIPWIRE_CANARY_DOMAIN", raising=False)

    config_module._load_dotenv(str(env_file))
    assert os.environ["TRIPWIRE_CANARY_DOMAIN"] == "from-file.example.com"
    assert os.environ["TRIPWIRE_STORE"] == "dynamodb"


def test_missing_dotenv_is_not_an_error():
    config_module._load_dotenv("/nonexistent/.env")
