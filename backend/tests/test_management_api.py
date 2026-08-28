from __future__ import annotations

from backend.models import TokenType
from backend.tokens.generators import generate
from tests.conftest import AUTH, OWNER


def test_auth_is_required_everywhere(client):
    for method, path in [
        ("get", "/api/tokens"), ("get", "/api/events"), ("get", "/api/stats"),
        ("get", "/api/incidents"), ("get", "/api/channels"),
    ]:
        assert getattr(client, method)(path).status_code == 401


def test_wrong_bearer_token_is_rejected(client):
    resp = client.get("/api/tokens", headers={"Authorization": "Bearer nope"})
    assert resp.status_code == 401


def test_create_then_trigger_then_read_back(client, store):
    created = client.post("/api/tokens", headers=AUTH, json={
        "type": "decoy_file",
        "name": "Finance share passwords.txt",
        "placement": "\\\\fs01\\finance\\admin",
        "options": {"format": "passwords_txt"},
    })
    assert created.status_code == 201
    token = created.json()
    assert token["status"] == "armed"
    key = store.get_token(token["token_id"]).trigger_key

    client.get("/t/" + key, headers={"User-Agent": "curl/8.4.0",
                                     "X-Forwarded-For": "203.0.113.77"})

    listed = client.get("/api/tokens", headers=AUTH).json()["tokens"]
    assert listed[0]["status"] == "triggered"
    assert listed[0]["trigger_count"] == 1
    # The list view drops the decoy body; the detail view keeps it.
    assert "content" not in listed[0]["artifacts"]

    events = client.get("/api/events", headers=AUTH).json()["events"]
    assert events[0]["source_ip"] == "203.0.113.77"
    assert events[0]["classification"] == "suspect"
    assert events[0]["reasons"]


def test_tokens_are_owner_scoped(client, store, settings):
    other = generate(settings, "someone-else", TokenType.CANARY_URL, "not yours")
    store.put_token(other)

    assert client.get("/api/tokens/" + other.token_id, headers=AUTH).status_code == 404
    assert client.delete("/api/tokens/" + other.token_id, headers=AUTH).status_code == 404
    # And it never shows up in the caller's own list.
    assert client.get("/api/tokens", headers=AUTH).json()["tokens"] == []


def test_events_for_another_owners_token_are_not_readable(client, store, settings):
    other = generate(settings, "someone-else", TokenType.CANARY_URL, "not yours")
    store.put_token(other)
    client.get("/t/" + other.trigger_key)  # fires, but for the other owner

    resp = client.get("/api/events", headers=AUTH, params={"token_id": other.token_id})
    assert resp.status_code == 404
    assert client.get("/api/events", headers=AUTH).json()["events"] == []


def test_decoy_download_returns_the_planted_bytes(client, store):
    token = client.post("/api/tokens", headers=AUTH, json={
        "type": "decoy_file", "name": "kubeconfig", "options": {"format": "kubeconfig"},
    }).json()

    resp = client.get("/api/tokens/{}/download".format(token["token_id"]), headers=AUTH)
    assert resp.status_code == 200
    assert "attachment" in resp.headers["content-disposition"]
    assert resp.text == token["artifacts"]["content"]
    # Downloading twice must give the same file, or you can't tell copies apart.
    again = client.get("/api/tokens/{}/download".format(token["token_id"]), headers=AUTH)
    assert again.text == resp.text


def test_download_rejects_non_file_tokens(client):
    token = client.post("/api/tokens", headers=AUTH,
                        json={"type": "canary_url", "name": "url"}).json()
    resp = client.get("/api/tokens/{}/download".format(token["token_id"]), headers=AUTH)
    assert resp.status_code == 400


def test_ignore_sources_must_be_valid_cidrs(client):
    resp = client.post("/api/tokens", headers=AUTH, json={
        "type": "canary_url", "name": "url", "ignore_sources": ["office-wifi"],
    })
    assert resp.status_code == 422


def test_channel_config_is_validated_and_redacted(client):
    assert client.post("/api/channels", headers=AUTH, json={
        "type": "slack", "name": "soc", "config": {"url": "http://evil.example/x"},
    }).status_code == 400
    assert client.post("/api/channels", headers=AUTH, json={
        "type": "sms", "name": "oncall", "config": {"phone_number": "555-0123"},
    }).status_code == 400

    created = client.post("/api/channels", headers=AUTH, json={
        "type": "slack", "name": "soc",
        "config": {"url": "https://hooks.slack.com/services/T000/B000/abcdefghijklmnop"},
    })
    assert created.status_code == 201
    # A Slack webhook URL is a bearer secret; the API must not hand it back.
    assert "abcdefghijklmnop" not in created.text
    assert "abcdefghijklmnop" not in client.get("/api/channels", headers=AUTH).text


def test_update_and_delete_token(client, store):
    token = client.post("/api/tokens", headers=AUTH,
                        json={"type": "canary_url", "name": "url"}).json()
    patched = client.patch("/api/tokens/" + token["token_id"], headers=AUTH,
                           json={"placement": "wiki page 44", "status": "disabled"})
    assert patched.json()["placement"] == "wiki page 44"
    assert patched.json()["status"] == "disabled"

    assert client.delete("/api/tokens/" + token["token_id"], headers=AUTH).status_code == 204
    assert store.get_token(token["token_id"]) is None


def test_token_type_catalogue_covers_every_type(client):
    catalogue = client.get("/api/token-types").json()["types"]
    assert set(catalogue) == {t.value for t in TokenType}


def test_stats_and_incidents_shape(client, store):
    token = client.post("/api/tokens", headers=AUTH,
                        json={"type": "canary_url", "name": "url"}).json()
    key = store.get_token(token["token_id"]).trigger_key
    client.get("/t/" + key, headers={"X-Forwarded-For": "203.0.113.5",
                                     "User-Agent": "curl/8.4.0"})

    stats = client.get("/api/stats", headers=AUTH).json()
    assert stats["total_events"] == 1 and stats["suspect_events"] == 1
    assert stats["tokens"]["triggered"] == 1
    assert "by_day" in stats and "map_points" in stats

    incidents = client.get("/api/incidents", headers=AUTH).json()["incidents"]
    assert len(incidents) == 1
    assert incidents[0]["actor_ip"] == "203.0.113.5"
    assert "203.0.113.5" in incidents[0]["narrative"]
