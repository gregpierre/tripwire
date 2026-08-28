"""Turning a raw request into evidence.

The two jobs here are getting the *actual* client IP (harder than it looks
behind a CDN, and worth getting right — a wrong answer here is a wrong pin on
the dashboard map and a wrong answer to "was this us?") and adding context:
geolocation, and what kind of software made the request.
"""

from __future__ import annotations

import ipaddress
import re
import threading
import time
from typing import Any, Dict, List, Mapping, Optional, Tuple

from ..config import Settings
from ..models import Geo


# --- client IP ------------------------------------------------------------

def _norm(ip: str) -> Optional[str]:
    ip = ip.strip()
    if not ip:
        return None
    # X-Forwarded-For sometimes carries "ip:port" for IPv4 and "[ip]:port" v6.
    if ip.startswith("["):
        ip = ip.split("]")[0][1:]
    elif ip.count(":") == 1 and "." in ip:
        ip = ip.split(":")[0]
    try:
        return str(ipaddress.ip_address(ip))
    except ValueError:
        return None


def client_ip(
    headers: Mapping[str, str], remote_addr: Optional[str], trusted_proxy_hops: int = 1
) -> Optional[str]:
    """Resolve the client IP from XFF, trusting exactly `trusted_proxy_hops`
    entries appended by our own infrastructure.

    X-Forwarded-For is client-appended and therefore attacker-controlled on the
    left. Only the rightmost N entries — the ones our own proxies wrote — can be
    trusted, so we index from the right rather than taking `xff[0]` like most
    tutorials do. `trusted_proxy_hops=0` ignores the header entirely.
    """
    if trusted_proxy_hops > 0:
        raw = headers.get("x-forwarded-for") or headers.get("X-Forwarded-For")
        if raw:
            hops = [h for h in (_norm(p) for p in raw.split(",")) if h]
            if hops:
                idx = max(0, len(hops) - trusted_proxy_hops)
                return hops[idx]
    return _norm(remote_addr or "")


def is_internal(ip: Optional[str]) -> bool:
    if not ip:
        return True
    try:
        addr = ipaddress.ip_address(ip)
    except ValueError:
        return True
    return addr.is_private or addr.is_loopback or addr.is_reserved or addr.is_link_local


def ip_matches_any(ip: Optional[str], patterns: List[str]) -> bool:
    """Match an IP against a list of exact addresses and CIDRs."""
    if not ip:
        return False
    try:
        addr = ipaddress.ip_address(ip)
    except ValueError:
        return False
    for pattern in patterns:
        pattern = pattern.strip()
        if not pattern:
            continue
        try:
            if "/" in pattern:
                if addr in ipaddress.ip_network(pattern, strict=False):
                    return True
            elif addr == ipaddress.ip_address(pattern):
                return True
        except ValueError:
            continue
    return False


# --- geolocation ----------------------------------------------------------

class _GeoCache:
    """Small TTL cache. Attackers retry; we shouldn't re-bill the lookup."""

    def __init__(self, ttl_s: int = 86400, max_entries: int = 2048):
        self._ttl = ttl_s
        self._max = max_entries
        self._lock = threading.Lock()
        self._data: Dict[str, Tuple[float, Geo]] = {}

    def get(self, ip: str) -> Optional[Geo]:
        with self._lock:
            hit = self._data.get(ip)
            if not hit:
                return None
            ts, geo = hit
            if time.time() - ts > self._ttl:
                self._data.pop(ip, None)
                return None
            return geo

    def put(self, ip: str, geo: Geo) -> None:
        with self._lock:
            if len(self._data) >= self._max:
                self._data.clear()
            self._data[ip] = (time.time(), geo)


_cache = _GeoCache()


def geolocate(settings: Settings, ip: Optional[str]) -> Geo:
    """Best-effort. Never raises, never blocks longer than the configured
    timeout: a slow geo provider must not delay recording the event."""
    if not ip or is_internal(ip):
        return Geo()
    if settings.geoip_provider == "none":
        return Geo()
    cached = _cache.get(ip)
    if cached is not None:
        return cached
    try:
        geo = _lookup(settings, ip)
    except Exception:
        geo = Geo()
    _cache.put(ip, geo)
    return geo


def _lookup(settings: Settings, ip: str) -> Geo:
    import requests

    provider = settings.geoip_provider
    if provider == "ipapi":
        # ip-api.com: free, no key, 45 req/min — fine for honeytoken volume.
        resp = requests.get(
            "http://ip-api.com/json/{}".format(ip),
            params={"fields": "status,country,regionName,city,lat,lon,as,org"},
            timeout=settings.geoip_timeout_s,
        )
        data = resp.json()
        if data.get("status") != "success":
            return Geo()
        return Geo(
            country=data.get("country"), region=data.get("regionName"),
            city=data.get("city"), lat=data.get("lat"), lon=data.get("lon"),
            asn=(data.get("as") or "").split(" ")[0] or None, org=data.get("org"),
        )
    if provider == "ipinfo":
        headers = {"Authorization": "Bearer {}".format(settings.geoip_token)} if settings.geoip_token else {}
        resp = requests.get(
            "https://ipinfo.io/{}/json".format(ip), headers=headers,
            timeout=settings.geoip_timeout_s,
        )
        data = resp.json()
        loc = (data.get("loc") or ",").split(",")
        org = data.get("org") or ""
        return Geo(
            country=data.get("country"), region=data.get("region"), city=data.get("city"),
            lat=float(loc[0]) if loc[0] else None,
            lon=float(loc[1]) if len(loc) > 1 and loc[1] else None,
            asn=org.split(" ")[0] if org.startswith("AS") else None,
            org=org or None,
        )
    return Geo()


# --- user agent -----------------------------------------------------------

# Ordered: first match wins, so specific clients beat the generic patterns.
_UA_TOOLS: List[Tuple[str, str]] = [
    (r"aws-cli", "aws-cli"),
    (r"aws-sdk-|Boto3|botocore", "aws-sdk"),
    (r"kubectl|kubernetes/", "kubectl"),
    (r"\bgit/", "git"),
    (r"curl/", "curl"),
    (r"Wget/", "wget"),
    (r"python-requests|python-urllib|urllib3|aiohttp|httpx", "python-http"),
    (r"Go-http-client|Go-Resty", "go-http"),
    (r"okhttp|Java/|Apache-HttpClient", "java-http"),
    (r"PowerShell|WindowsPowerShell|Microsoft \.NET", "powershell"),
    (r"node-fetch|axios|got \(", "node-http"),
    (r"libwww-perl|LWP::", "perl"),
    (r"Postman|Insomnia", "api-client"),
]

_UA_BROWSERS: List[Tuple[str, str]] = [
    (r"Edg/", "edge"),
    (r"OPR/|Opera", "opera"),
    (r"Firefox/", "firefox"),
    (r"Chrome/|CriOS", "chrome"),
    (r"Safari/", "safari"),
    (r"Mozilla/", "browser"),
]


def parse_user_agent(ua: Optional[str]) -> Dict[str, Any]:
    """Classify the client into browser / tool / unknown.

    Not a full UA database — deliberately. What matters for detection is the
    coarse question "did a person click this, or did a script fetch it?", and
    a script announcing itself as `aws-cli/2.15.0` is telling you a great deal
    about what the operator was doing at the time.
    """
    if not ua:
        return {"kind": "none", "client": None, "raw": None}
    for pattern, name in _UA_TOOLS:
        if re.search(pattern, ua, re.I):
            return {"kind": "tool", "client": name, "raw": ua}
    for pattern, name in _UA_BROWSERS:
        if re.search(pattern, ua):
            return {"kind": "browser", "client": name, "raw": ua}
    return {"kind": "unknown", "client": None, "raw": ua}


# Headers worth keeping as evidence. Everything else is dropped: the listener
# is a place attacker-controlled data lands, and storing less of it is cheaper
# and safer than sanitising all of it later.
_EVIDENCE_HEADERS = (
    "referer", "origin", "accept", "accept-language", "host",
    "x-forwarded-for", "x-real-ip", "cf-connecting-ip", "cf-ipcountry",
    "sec-fetch-dest", "sec-fetch-mode", "sec-fetch-site", "purpose", "x-purpose",
    "x-moz", "authorization",
)

_MAX_HEADER_LEN = 512


def evidence_headers(headers: Mapping[str, str]) -> Dict[str, str]:
    out: Dict[str, str] = {}
    for name in _EVIDENCE_HEADERS:
        value = headers.get(name) or headers.get(name.title())
        if not value:
            continue
        if name == "authorization":
            # Keep the scheme and enough of the credential to correlate with a
            # token, never the whole thing.
            parts = value.split(" ", 1)
            value = parts[0] + " " + (parts[1][:12] + "…" if len(parts) > 1 else "")
        out[name] = value[:_MAX_HEADER_LEN]
    return out
