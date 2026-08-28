from __future__ import annotations

from backend.detect.classify import classify, should_alert
from backend.detect.enrich import client_ip, evidence_headers, is_internal, parse_user_agent
from backend.detect.events import record_trigger
from backend.models import Classification, TokenStatus, TokenType, Vector
from backend.tokens.generators import generate


# --- client IP ------------------------------------------------------------

def test_xff_is_read_from_the_right_not_the_left():
    # An attacker can prepend anything to X-Forwarded-For. Only the entries our
    # own proxies appended (the rightmost N) can be trusted.
    headers = {"x-forwarded-for": "6.6.6.6, 203.0.113.9"}
    assert client_ip(headers, "10.0.0.1", trusted_proxy_hops=1) == "203.0.113.9"
    assert client_ip(headers, "10.0.0.1", trusted_proxy_hops=2) == "6.6.6.6"
    assert client_ip(headers, "10.0.0.1", trusted_proxy_hops=0) == "10.0.0.1"


def test_ipv4_port_and_ipv6_bracket_forms_are_parsed():
    assert client_ip({}, "198.51.100.7:51234", 0) == "198.51.100.7"
    assert client_ip({"x-forwarded-for": "[2001:db8::1]:443"}, None, 1) == "2001:db8::1"


def test_garbage_xff_falls_back_to_socket_address():
    assert client_ip({"x-forwarded-for": "not-an-ip"}, "203.0.113.5", 1) == "203.0.113.5"


def test_internal_addresses_are_recognised():
    assert is_internal("10.1.1.1") and is_internal("127.0.0.1") and is_internal(None)
    assert not is_internal("8.8.8.8")


def test_authorization_header_is_truncated_in_evidence():
    kept = evidence_headers({"authorization": "Bearer sk_live_supersecretvalue12345"})
    assert "supersecret" not in kept["authorization"]
    assert kept["authorization"].startswith("Bearer ")


# --- user agent -----------------------------------------------------------

def test_tooling_is_distinguished_from_browsers():
    assert parse_user_agent("aws-cli/2.15.0 Python/3.11")["client"] == "aws-cli"
    assert parse_user_agent("kubectl/v1.29.0")["client"] == "kubectl"
    assert parse_user_agent("Mozilla/5.0 Chrome/120")["kind"] == "browser"
    assert parse_user_agent(None)["kind"] == "none"


# --- classification -------------------------------------------------------

def _classify(token, ua, ip="203.0.113.4", vector=Vector.HTTP, evidence=None, first=True):
    return classify(
        token, vector, ip, ua, parse_user_agent(ua), evidence or {}, is_first_trigger=first
    )


def test_slack_unfurl_does_not_page_anyone(settings):
    token = generate(settings, "o", TokenType.CANARY_URL, "wiki link")
    classification, severity, reasons = _classify(token, "Slackbot-LinkExpanding 1.0")
    assert classification == Classification.LINK_PREVIEW
    assert not should_alert(classification, severity, settings.alert_min_severity)
    assert "Slack" in reasons[0]


def test_ignore_list_marks_self_test_and_never_alerts(settings):
    token = generate(settings, "o", TokenType.CANARY_URL, "office test")
    token.ignore_sources = ["198.51.100.0/24"]
    classification, severity, _ = _classify(token, "curl/8.4.0", ip="198.51.100.77")
    assert classification == Classification.SELF_TEST
    assert severity == 0
    assert not should_alert(classification, severity, settings.alert_min_severity)


def test_credential_use_scores_higher_than_a_url_fetch(settings):
    creds = generate(settings, "o", TokenType.AWS_KEYS, "keys")
    url = generate(settings, "o", TokenType.CANARY_URL, "url")
    _, cred_severity, _ = _classify(creds, "aws-cli/2.15.0", vector=Vector.CLOUDTRAIL)
    _, url_severity, _ = _classify(url, "Mozilla/5.0 Chrome/120")
    assert cred_severity > url_severity
    assert cred_severity >= 80


def test_scanner_spraying_generic_paths_is_downgraded(settings):
    token = generate(settings, "o", TokenType.CANARY_URL, "url")
    classification, severity, _ = _classify(
        token, "Mozilla/5.0", evidence={"path": "/.env", "method": "GET"}
    )
    assert classification == Classification.SCANNER
    assert severity < settings.alert_min_severity


def test_prefetch_is_penalised(settings):
    token = generate(settings, "o", TokenType.CANARY_URL, "url")
    _, plain, _ = _classify(token, "Mozilla/5.0 Chrome/120", evidence={"method": "GET"})
    _, prefetched, _ = _classify(
        token, "Mozilla/5.0 Chrome/120",
        evidence={"method": "GET", "headers": {"purpose": "prefetch"}},
    )
    assert prefetched < plain


# --- recording ------------------------------------------------------------

def test_recording_updates_the_token_and_stores_the_event(store, settings):
    token = generate(settings, "owner-a", TokenType.CANARY_URL, "wiki")
    store.put_token(token)

    event = record_trigger(
        store, settings, token, Vector.HTTP, source_ip="203.0.113.9",
        user_agent="curl/8.4.0", evidence={"method": "GET", "path": "/t/x"},
    )
    assert event.classification == Classification.SUSPECT
    assert store.get_token(token.token_id).status == TokenStatus.TRIGGERED
    assert store.get_token(token.token_id).trigger_count == 1
    assert len(store.list_events("owner-a")) == 1


def test_self_test_leaves_the_token_armed(store, settings):
    token = generate(settings, "owner-a", TokenType.CANARY_URL, "wiki")
    token.ignore_sources = ["203.0.113.0/24"]
    store.put_token(token)

    event = record_trigger(store, settings, token, Vector.HTTP, source_ip="203.0.113.9")
    assert event.classification == Classification.SELF_TEST
    # Testing your own token shouldn't make the dashboard scream "TRIGGERED".
    assert store.get_token(token.token_id).status == TokenStatus.ARMED
    assert store.get_token(token.token_id).trigger_count == 1
    assert event.suppression_reason


def test_attributed_bots_do_not_burn_the_token(store, settings):
    token = generate(settings, "owner-a", TokenType.CANARY_URL, "wiki link")
    store.put_token(token)

    record_trigger(store, settings, token, Vector.HTTP, source_ip="52.90.1.4",
                   user_agent="Slackbot-LinkExpanding 1.0")
    record_trigger(store, settings, token, Vector.HTTP, source_ip="66.249.66.1",
                   user_agent="Mozilla/5.0 (compatible; Googlebot/2.1)")

    stored = store.get_token(token.token_id)
    # Both are recorded, but a Slack unfurl is not a breach and the dashboard
    # should not claim it is.
    assert stored.trigger_count == 2
    assert stored.status == TokenStatus.ARMED
    assert len(store.list_events("owner-a")) == 2


def test_a_scanner_does_burn_the_token(store, settings):
    token = generate(settings, "owner-a", TokenType.CANARY_URL, "wiki link")
    store.put_token(token)
    record_trigger(store, settings, token, Vector.HTTP, source_ip="45.14.2.9",
                   user_agent="masscan/1.3")
    # Untargeted, but something genuinely found the URL. That is worth a flag.
    assert store.get_token(token.token_id).status == TokenStatus.TRIGGERED
