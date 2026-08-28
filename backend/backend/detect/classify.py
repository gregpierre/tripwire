"""Classification and severity scoring.

This is the part that decides whether a trigger is worth waking someone up
for. A honeytoken has a near-zero false positive *rate* in theory; in practice
the internet is full of software that fetches URLs on your behalf, and a
detection product that pages at 2am because Slack unfurled a link is a
detection product that gets muted in week two.

So every event is still recorded — nothing is dropped — but it is labelled,
and only unattributed triggers page by default.
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Tuple

from ..models import Classification, Token, TokenType, Vector
from .enrich import ip_matches_any

# Link unfurlers. These are the single biggest source of honeytoken false
# positives: paste a canary URL into a chat to show a colleague and the chat
# platform fetches it before the message even renders.
_LINK_PREVIEW = [
    (r"Slackbot|Slack-ImgProxy|Slack-LinkExpanding", "Slack link unfurl"),
    (r"Twitterbot", "Twitter/X card fetch"),
    (r"facebookexternalhit|facebookcatalog", "Facebook link preview"),
    (r"Discordbot", "Discord link preview"),
    (r"TelegramBot", "Telegram link preview"),
    (r"WhatsApp", "WhatsApp link preview"),
    (r"LinkedInBot", "LinkedIn link preview"),
    (r"SkypeUriPreview", "Skype link preview"),
    (r"BingPreview|OutlookSafeLinks|SafeLinks", "Microsoft SafeLinks scan"),
    (r"Google-Apps-Script|GoogleDocs|Google Favicon", "Google Workspace fetch"),
    (r"Zoom|Mattermost|Iframely|Embedly", "Chat/embed link preview"),
    (r"Mastodon|Pleroma|Akkoma", "Fediverse link preview"),
    (r"redditbot", "Reddit link preview"),
]

_CRAWLERS = [
    (r"Googlebot|AdsBot-Google|Mediapartners-Google", "Googlebot"),
    (r"bingbot|msnbot", "Bingbot"),
    (r"DuckDuckBot|DuckDuckGo", "DuckDuckBot"),
    (r"Applebot", "Applebot"),
    (r"YandexBot", "YandexBot"),
    (r"Baiduspider", "Baiduspider"),
    (r"AhrefsBot|SemrushBot|MJ12bot|DotBot|PetalBot|Bytespider", "SEO/marketing crawler"),
    (r"GPTBot|ClaudeBot|CCBot|Amazonbot|PerplexityBot|Google-Extended", "AI/dataset crawler"),
    (r"UptimeRobot|Pingdom|StatusCake|Site24x7", "Uptime monitor"),
]

_SCANNERS = [
    (r"masscan|zgrab|ZmEu|Nmap|nuclei|sqlmap|WPScan", "Mass scanner / offensive tool"),
    (r"Censys|Shodan|InternetMeasurement|Expanse|paloaltonetworks|Odin|NetSystemsResearch",
     "Internet-wide measurement scanner"),
    (r"l9explore|CensysInspect|scaninfo|Gozilla", "Internet-wide measurement scanner"),
]

# Paths that indicate someone is spraying the host, not following our bait.
_SPRAY_PATHS = re.compile(
    r"^/(\.env|\.git|wp-|wordpress|admin|phpmyadmin|xmlrpc\.php|vendor/|actuator|"
    r"config\.json|\.aws/|owa/|autodiscover)", re.I
)


def _match(patterns: List[Tuple[str, str]], ua: str) -> Optional[str]:
    for pattern, label in patterns:
        if re.search(pattern, ua, re.I):
            return label
    return None


def classify(
    token: Token,
    vector: Vector,
    source_ip: Optional[str],
    user_agent: Optional[str],
    ua_info: Dict[str, Any],
    evidence: Dict[str, Any],
    owner_ignore_sources: Optional[List[str]] = None,
    is_first_trigger: bool = False,
) -> Tuple[Classification, int, List[str]]:
    """Return (classification, severity 0-100, human-readable reasons)."""
    reasons: List[str] = []
    ua = user_agent or ""
    ignore_sources = list(token.ignore_sources or []) + list(owner_ignore_sources or [])

    # 1. Known-good source wins over everything: you testing your own token
    # from the office should never page the on-call.
    if ip_matches_any(source_ip, ignore_sources):
        return Classification.SELF_TEST, 0, ["Source IP is in this token's ignore list"]

    # 2. Attributed automation.
    label = _match(_LINK_PREVIEW, ua)
    if label:
        return (
            Classification.LINK_PREVIEW, 10,
            ["{} — the URL was pasted somewhere that unfurls links, not opened by a person".format(label)],
        )
    label = _match(_CRAWLERS, ua)
    if label:
        return (
            Classification.CRAWLER, 15,
            ["{} — the token URL is reachable from something a crawler indexed".format(label)],
        )
    label = _match(_SCANNERS, ua)
    if label:
        return Classification.SCANNER, 25, ["{} — untargeted internet background noise".format(label)]

    path = str(evidence.get("path") or "")
    if vector == Vector.HTTP and _SPRAY_PATHS.match(path) and token.trigger_key not in path:
        return (
            Classification.SCANNER, 25,
            ["Request hit a generic scanner path ({}) rather than the token's own URL".format(path[:60])],
        )

    # 3. Unattributed. Score it.
    severity = 60
    reasons.append("Unattributed request — no known crawler, preview bot or scanner signature")
    severity += _vector_weight(vector, reasons)
    severity += _token_weight(token, reasons)
    severity += _client_weight(ua_info, reasons)
    severity += _request_weight(evidence, reasons)
    if is_first_trigger:
        severity += 10
        reasons.append("First time this token has ever fired")
    if not ua:
        severity += 5
        reasons.append("No User-Agent sent — typical of a raw socket or a stripped-down client")

    return Classification.SUSPECT, max(0, min(100, severity)), reasons


def _vector_weight(vector: Vector, reasons: List[str]) -> int:
    if vector == Vector.CLOUDTRAIL:
        reasons.append("Credential was actually used against AWS — this is a use, not a read")
        return 20
    if vector == Vector.DNS:
        reasons.append("Resolved via DNS — fires even where outbound HTTP is blocked")
        return 5
    if vector == Vector.EMAIL:
        reasons.append("Mail delivered to a honey address that no legitimate sender knows")
        return 10
    return 0


# Credential-shaped tokens are a stronger signal than URL-shaped ones: nobody
# accidentally authenticates with a key they found in a file.
_HIGH_VALUE = {TokenType.AWS_KEYS, TokenType.API_KEY, TokenType.DB_ROW, TokenType.HONEY_EMAIL}


def _token_weight(token: Token, reasons: List[str]) -> int:
    if token.type in _HIGH_VALUE:
        reasons.append("{} token — using it requires a deliberate act, not a stray click".format(token.type.value))
        return 15
    return 0


def _client_weight(ua_info: Dict[str, Any], reasons: List[str]) -> int:
    if ua_info.get("kind") == "tool":
        client = ua_info.get("client")
        reasons.append("Fetched by tooling ({}), not a browser".format(client))
        # kubectl/aws-cli against a planted config is about as unambiguous as
        # this technique gets.
        return 15 if client in ("kubectl", "aws-cli", "aws-sdk", "git") else 10
    return 0


def _request_weight(evidence: Dict[str, Any], reasons: List[str]) -> int:
    delta = 0
    headers = evidence.get("headers") or {}
    method = (evidence.get("method") or "GET").upper()
    if method in ("POST", "PUT", "PATCH", "DELETE"):
        delta += 5
        reasons.append("{} request — the client tried to interact, not just read".format(method))
    if method == "HEAD":
        delta -= 10
        reasons.append("HEAD request — consistent with a link checker rather than a reader")
    if headers.get("purpose") == "prefetch" or headers.get("x-moz") == "prefetch":
        delta -= 15
        reasons.append("Browser prefetch header present — the user may never have seen this")
    if headers.get("sec-fetch-site") == "same-origin":
        delta -= 5
        reasons.append("Same-origin fetch — likely a page on our own listener, not the bait")
    if headers.get("authorization"):
        delta += 10
        reasons.append("Client presented the planted credential in an Authorization header")
    return delta


def should_alert(classification: Classification, severity: int, min_severity: int) -> bool:
    if classification == Classification.SELF_TEST:
        return False
    return severity >= min_severity
