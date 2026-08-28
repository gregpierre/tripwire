from __future__ import annotations

import json

from backend.models import TokenType, Vector
from backend.security import SIGNATURE_HEADER, derive_secret, sign
from backend.tokens.generators import generate, ingest_secret
from tests.conftest import OWNER


def _plant(store, settings, token_type=TokenType.CANARY_URL, **kw):
    token = generate(settings, OWNER, token_type, kw.pop("name", "bait"), **kw)
    store.put_token(token)
    return token


def test_visiting_a_canary_url_records_an_event(client, store, settings):
    token = _plant(store, settings)
    resp = client.get(
        "/t/" + token.trigger_key,
        headers={"User-Agent": "curl/8.4.0", "X-Forwarded-For": "203.0.113.10"},
    )
    assert resp.status_code == 404  # the decoy response, not a failure

    events = store.list_events(OWNER)
    assert len(events) == 1
    assert events[0].source_ip == "203.0.113.10"
    assert events[0].vector == Vector.HTTP
    assert events[0].evidence["client"]["client"] == "curl"


def test_a_real_token_and_an_unknown_url_are_indistinguishable(client, store, settings):
    token = _plant(store, settings)
    headers = {"User-Agent": "Mozilla/5.0"}
    hit = client.get("/t/" + token.trigger_key, headers=headers)
    miss = client.get("/t/" + "z" * 24, headers=headers)

    # Identical status, body and every header that isn't per-request. If these
    # ever diverge, an attacker can probe a host and map your canaries.
    assert hit.status_code == miss.status_code
    assert hit.content == miss.content
    ignorable = {"date", "content-length"}
    assert {k: v for k, v in hit.headers.items() if k.lower() not in ignorable} == \
           {k: v for k, v in miss.headers.items() if k.lower() not in ignorable}
    assert len(store.list_events(OWNER)) == 1


def test_web_bug_returns_a_real_image(client, store, settings):
    token = _plant(store, settings, TokenType.WEB_BUG)
    resp = client.get("/t/{}.png".format(token.trigger_key))
    assert resp.headers["content-type"] == "image/gif"
    assert resp.content.startswith(b"GIF89a")
    assert resp.headers["cache-control"].startswith("no-store")
    assert len(store.list_events(OWNER)) == 1


def test_api_shaped_requests_get_an_api_shaped_decoy(client, store, settings):
    token = _plant(store, settings, TokenType.API_KEY)
    resp = client.get("/v1/account", headers={"Authorization": "Bearer " + token.trigger_key})
    assert resp.status_code == 401
    assert "security token" in resp.json()["message"]

    events = store.list_events(OWNER)
    assert len(events) == 1
    # The key itself must not be echoed back into storage in full.
    assert token.trigger_key not in json.dumps(events[0].evidence)


def test_basic_auth_password_resolves_a_git_credentials_decoy(client, store, settings):
    import base64

    token = _plant(store, settings, TokenType.DECOY_FILE, options={"format": "git_credentials"})
    creds = base64.b64encode(
        "ci-deploy:glpat-{}".format(token.trigger_key).encode()
    ).decode()
    client.get("/t/corp/repo.git/info/refs", headers={"Authorization": "Basic " + creds})
    assert len(store.list_events(OWNER)) == 1


def test_deep_paths_under_the_token_still_fire(client, store, settings):
    token = _plant(store, settings)
    client.get("/t/{}/vpn/login".format(token.trigger_key))
    events = store.list_events(OWNER)
    assert len(events) == 1
    assert events[0].evidence["path"] == "/t/{}/vpn/login".format(token.trigger_key)


def test_detection_failure_still_returns_the_decoy(client, store, settings, monkeypatch):
    token = _plant(store, settings)

    def boom(*a, **kw):
        raise RuntimeError("store is on fire")

    monkeypatch.setattr("backend.api.listeners.resolve_token", boom)
    resp = client.get("/t/" + token.trigger_key)
    # An error page here would be a tell that this URL is special.
    assert resp.status_code == 404
    assert b"404 Not Found" in resp.content


# --- ingest ---------------------------------------------------------------

def _signed(client, path, payload, secret):
    body = json.dumps(payload).encode()
    return client.post(
        path, content=body,
        headers={SIGNATURE_HEADER: sign(secret, body), "Content-Type": "application/json"},
    )


def test_cloudtrail_ingest_records_credential_use(client, store, settings):
    token = _plant(store, settings, TokenType.AWS_KEYS)
    payload = {"Records": [{
        "eventName": "GetCallerIdentity",
        "eventSource": "sts.amazonaws.com",
        "awsRegion": "us-east-1",
        "errorCode": "InvalidClientTokenId",
        "sourceIPAddress": "198.51.100.23",
        "userAgent": "aws-cli/2.15.0",
        "userIdentity": {"type": "IAMUser", "accessKeyId": token.trigger_key},
    }]}
    resp = _signed(client, "/ingest/cloudtrail", payload,
                   derive_secret(settings.signing_key, "cloudtrail"))
    assert resp.status_code == 200 and resp.json()["recorded"] == 1

    event = store.list_events(OWNER)[0]
    assert event.vector == Vector.CLOUDTRAIL
    assert event.evidence["event_name"] == "GetCallerIdentity"
    assert event.severity >= 80


def test_unsigned_ingest_is_refused(client, store, settings):
    _plant(store, settings, TokenType.AWS_KEYS)
    resp = client.post("/ingest/cloudtrail", json={"Records": []})
    assert resp.status_code == 401
    assert not store.list_events(OWNER)


def test_replayed_ingest_signature_is_refused(client, store, settings):
    token = _plant(store, settings, TokenType.AWS_KEYS)
    payload = {"eventName": "ListBuckets",
               "userIdentity": {"accessKeyId": token.trigger_key}}
    body = json.dumps(payload).encode()
    stale = sign(derive_secret(settings.signing_key, "cloudtrail"), body, ts=1_600_000_000)
    resp = client.post("/ingest/cloudtrail", content=body,
                       headers={SIGNATURE_HEADER: stale})
    assert resp.status_code == 401
    assert "window" in resp.json()["detail"]


def test_ingest_secrets_are_namespaced_per_purpose(client, store, settings):
    token = _plant(store, settings, TokenType.DNS_TOKEN)
    payload = {"query_name": "{}.dns.mail.example.com".format(token.trigger_key),
               "query_type": "A", "source_ip": "198.51.100.44"}
    # A CloudTrail secret must not be accepted on the DNS endpoint.
    bad = _signed(client, "/ingest/dns", payload,
                  derive_secret(settings.signing_key, "cloudtrail"))
    assert bad.status_code == 401

    good = _signed(client, "/ingest/dns", payload, derive_secret(settings.signing_key, "dns"))
    assert good.status_code == 200 and good.json()["recorded"] == 1
    assert store.list_events(OWNER)[0].vector == Vector.DNS


def test_email_ingest_resolves_the_honey_address(client, store, settings):
    token = _plant(store, settings, TokenType.HONEY_EMAIL, options={"label": "invoices"})
    payload = {
        "recipient": token.artifacts["email_address"],
        "mail_from": "attacker@example.org",
        "subject": "Invoice 44921",
        "source_ip": "198.51.100.9",
    }
    resp = _signed(client, "/ingest/email", payload, derive_secret(settings.signing_key, "email"))
    assert resp.json()["recorded"] == 1
    assert store.list_events(OWNER)[0].vector == Vector.EMAIL


def test_user_webhook_uses_a_per_token_secret(client, store, settings):
    token = _plant(store, settings, TokenType.FAKE_ENDPOINT)
    other = _plant(store, settings, TokenType.FAKE_ENDPOINT, name="other")
    payload = {"method": "GET", "path": "/admin/backup.zip", "source_ip": "198.51.100.3"}

    wrong = _signed(client, "/ingest/webhook/" + token.token_id, payload,
                    ingest_secret(settings.signing_key, other.token_id))
    assert wrong.status_code == 401

    right = _signed(client, "/ingest/webhook/" + token.token_id, payload,
                    ingest_secret(settings.signing_key, token.token_id))
    assert right.json()["recorded"] == 1
