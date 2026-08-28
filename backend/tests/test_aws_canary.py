"""Live-mode AWS canary credentials.

A simulated AKIA key can never fire — AWS rejects it before it is associated
with any account, so no CloudTrail anywhere records it. Live mode provisions a
real, permission-less IAM user instead. These tests pin the safety properties
of that path with a fake IAM client.
"""

from __future__ import annotations

import pytest

from backend.models import TokenType
from backend.tokens import aws_canary
from backend.tokens.generators import generate
from tests.conftest import AUTH, OWNER


class FakeIAM:
    def __init__(self, fail_on=None):
        self.users = {}
        self.keys = {}
        self.fail_on = fail_on
        self.calls = []

    def _maybe_fail(self, op):
        self.calls.append(op)
        if self.fail_on == op:
            raise RuntimeError("simulated IAM failure in " + op)

    def create_user(self, UserName, Path=None, PermissionsBoundary=None, Tags=None):
        self._maybe_fail("create_user")
        self.users[UserName] = {"Path": Path, "Boundary": PermissionsBoundary, "Tags": Tags}
        return {"User": {"UserName": UserName}}

    def create_access_key(self, UserName):
        self._maybe_fail("create_access_key")
        key = {"AccessKeyId": "AKIAREAL0000000" + str(len(self.keys)).rjust(2, "0"),
               "SecretAccessKey": "s" * 40}
        self.keys.setdefault(UserName, []).append(key)
        return {"AccessKey": key}

    def list_access_keys(self, UserName):
        return {"AccessKeyMetadata": self.keys.get(UserName, [])}

    def delete_access_key(self, UserName, AccessKeyId):
        self.keys[UserName] = [k for k in self.keys.get(UserName, [])
                               if k["AccessKeyId"] != AccessKeyId]

    def delete_user(self, UserName):
        self.users.pop(UserName, None)


@pytest.fixture
def live(settings, monkeypatch):
    monkeypatch.setattr(settings, "aws_token_mode", "live")
    monkeypatch.setattr(settings, "canary_boundary_arn",
                        "arn:aws:iam::123456789012:policy/tripwire-canary-deny-all")
    return settings


def test_provisioned_user_is_pathed_boundaried_and_tagged(live, settings):
    iam = FakeIAM()
    token = generate(settings, OWNER, TokenType.AWS_KEYS, "prod keys")
    artifacts = aws_canary.provision(settings, token, client=iam)

    user = iam.users[artifacts["iam_user_name"]]
    assert user["Path"] == aws_canary.CANARY_PATH
    # Without the boundary this would be a real credential with whatever the
    # account's defaults allow. It is the single most important line here.
    assert user["Boundary"] == settings.canary_boundary_arn
    assert {"Key": "tripwire:token_id", "Value": token.token_id} in user["Tags"]
    assert artifacts["mode"] == "live"
    assert artifacts["aws_secret_access_key"]


def test_failed_key_creation_leaves_no_orphan_user(live, settings):
    iam = FakeIAM(fail_on="create_access_key")
    token = generate(settings, OWNER, TokenType.AWS_KEYS, "prod keys")

    with pytest.raises(aws_canary.ProvisioningError):
        aws_canary.provision(settings, token, client=iam)
    assert iam.users == {}  # cleaned up rather than left half-built


def test_deprovision_removes_key_then_user(live, settings):
    iam = FakeIAM()
    token = generate(settings, OWNER, TokenType.AWS_KEYS, "prod keys")
    token.artifacts.update(aws_canary.provision(settings, token, client=iam))

    aws_canary.deprovision(settings, token, client=iam)
    assert iam.users == {}
    assert not iam.keys[token.artifacts["iam_user_name"]]


def test_deprovision_is_a_no_op_for_simulated_tokens(settings):
    iam = FakeIAM()
    token = generate(settings, OWNER, TokenType.AWS_KEYS, "prod keys")
    aws_canary.deprovision(settings, token, client=iam)
    assert iam.calls == []


def test_live_mode_requires_a_permissions_boundary(monkeypatch):
    from backend import config as config_module

    monkeypatch.setenv("TRIPWIRE_AWS_TOKEN_MODE", "live")
    monkeypatch.delenv("TRIPWIRE_CANARY_BOUNDARY_ARN", raising=False)
    settings = config_module.Settings()
    with pytest.raises(RuntimeError, match="BOUNDARY"):
        settings.validate()


def test_api_uses_the_real_key_as_the_trigger_key(client, store, live, monkeypatch):
    iam = FakeIAM()
    monkeypatch.setattr(aws_canary, "_iam", lambda settings: iam)

    created = client.post("/api/tokens", headers=AUTH,
                          json={"type": "aws_keys", "name": "break-glass"}).json()
    assert created["artifacts"]["mode"] == "live"
    real_key = created["artifacts"]["aws_access_key_id"]
    assert real_key.startswith("AKIAREAL")
    assert real_key in created["artifacts"]["credentials_file"]

    # CloudTrail reports the real key id, so that must be what we index on.
    assert store.get_token_by_trigger_key(real_key).token_id == created["token_id"]

    client.delete("/api/tokens/" + created["token_id"], headers=AUTH)
    assert iam.users == {}


def test_provisioning_failure_does_not_create_a_dead_token(client, store, live, monkeypatch):
    monkeypatch.setattr(aws_canary, "_iam", lambda settings: FakeIAM(fail_on="create_user"))

    resp = client.post("/api/tokens", headers=AUTH,
                       json={"type": "aws_keys", "name": "break-glass"})
    assert resp.status_code == 502
    # No token on the dashboard claiming to be armed while unable to fire.
    assert client.get("/api/tokens", headers=AUTH).json()["tokens"] == []
