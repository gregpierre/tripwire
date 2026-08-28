"""Decoy file builders.

Every format here is a file that (a) an attacker rummaging through a host or a
repo would stop and read, and (b) contains something that phones home when
*used*. Two different mechanisms show up:

  * **Open-time beacons** — HTML/SVG with a remote image reference. Fires the
    moment the file is rendered.
  * **Use-time beacons** — credentials whose endpoint is the listener itself
    (kubeconfig `server:`, `.git-credentials` host, the "VPN portal" URL in a
    passwords file). Nothing fires when the file is read, only when someone
    acts on what they found. Slower, but a far stronger signal: reading a file
    can be an accident, authenticating with what's inside it cannot.

File contents are generated once, at token creation, and stored on the token,
so every download returns byte-identical bait — you always know which copy you
planted where.
"""

from __future__ import annotations

from typing import Any, Dict, Tuple

from ..config import Settings

DECOY_FORMATS: Dict[str, Dict[str, str]] = {
    "passwords_txt": {
        "filename": "passwords.txt",
        "content_type": "text/plain; charset=utf-8",
        "hint": "Drop on a file share, a desktop, or an S3 bucket. Fires when someone "
                "tries the VPN portal URL or the AWS key inside it.",
    },
    "dotenv": {
        "filename": ".env",
        "content_type": "text/plain; charset=utf-8",
        "hint": "Leave in a repo root or a deploy directory. Fires when the API key or "
                "database host inside it is used.",
    },
    "credentials_csv": {
        "filename": "employee_credentials_export.csv",
        "content_type": "text/csv; charset=utf-8",
        "hint": "Looks like an HR/IT export. Fires when a listed account URL is opened "
                "or a listed honey address is mailed.",
    },
    "html_doc": {
        "filename": "Q4_Compensation_Review.html",
        "content_type": "text/html; charset=utf-8",
        "hint": "Fires the instant the document is opened in anything that loads remote "
                "images. Fastest signal of the file formats.",
    },
    "svg_image": {
        "filename": "network_diagram.svg",
        "content_type": "image/svg+xml",
        "hint": "Fires when previewed in a browser or a viewer that resolves external "
                "image references.",
    },
    "kubeconfig": {
        "filename": "config",
        "content_type": "text/yaml; charset=utf-8",
        "hint": "Plant at ~/.kube/config on a jump box. The cluster API server address "
                "is the listener, so the first `kubectl get pods` fires it — and the "
                "user-agent tells you which client and version they ran.",
    },
    "git_credentials": {
        "filename": ".git-credentials",
        "content_type": "text/plain; charset=utf-8",
        "hint": "Plant in a home directory. Fires on the first `git clone` or `git fetch` "
                "against the fake internal host.",
    },
}


def build_decoy(
    settings: Settings, trigger_key: str, fmt: str, opts: Dict[str, Any]
) -> Tuple[str, str, str]:
    """Returns (filename, content, content_type)."""
    meta = DECOY_FORMATS[fmt]
    content = _BUILDERS[fmt](settings, trigger_key, opts)
    filename = opts.get("filename") or meta["filename"]
    return filename, content, meta["content_type"]


def _base(settings: Settings) -> str:
    return settings.listener_base_url


def _host(settings: Settings) -> str:
    """Hostname portion of the listener, for the credential-shaped decoys where
    a bare `https://` prefix would give the game away."""
    base = settings.listener_base_url
    for scheme in ("https://", "http://"):
        if base.startswith(scheme):
            return base[len(scheme):]
    return base


def _passwords_txt(settings: Settings, key: str, opts: Dict[str, Any]) -> str:
    from .generators import fake_aws_access_key_id, fake_aws_secret

    return (
        "# IT handover notes - DO NOT SHARE\n"
        "# last updated by j.mercer, moved off the wiki after the audit\n"
        "\n"
        "VPN portal (admin):   {base}/t/{key}/vpn\n"
        "  user: svc-netadmin\n"
        "  pass: W1nter!Bridge2019\n"
        "\n"
        "Backup NAS (\\\\nas01\\backups)\n"
        "  user: backup_operator\n"
        "  pass: Bkp#Oper2021\n"
        "\n"
        "AWS root break-glass (billing account)\n"
        "  aws_access_key_id     = {akid}\n"
        "  aws_secret_access_key = {secret}\n"
        "\n"
        "Grafana:  {base}/t/{key}/grafana   admin / Gr@fana-Ops\n"
    ).format(base=_base(settings), key=key,
             akid=fake_aws_access_key_id(), secret=fake_aws_secret())


def _dotenv(settings: Settings, key: str, opts: Dict[str, Any]) -> str:
    from .generators import fake_api_key

    return (
        "NODE_ENV=production\n"
        "PORT=8080\n"
        "\n"
        "# internal billing service\n"
        "BILLING_API_URL={base}/t/{key}/v1\n"
        "BILLING_API_KEY={api_key}\n"
        "\n"
        "DATABASE_URL=postgres://app_rw:Pg-Prod-9931@db-prod-01.internal:5432/app\n"
        "REDIS_URL=redis://cache-01.internal:6379/0\n"
        "\n"
        "SESSION_SECRET=8f4b1c0d9a7e6350b2ac1de47f09b5aa\n"
        "SENTRY_DSN=https://4c1f9a@sentry.internal/17\n"
    ).format(base=_base(settings), key=key, api_key=fake_api_key())


def _credentials_csv(settings: Settings, key: str, opts: Dict[str, Any]) -> str:
    from .generators import honey_email

    addr = honey_email(settings, key, "l.chen")
    return (
        "employee_id,full_name,email,role,temp_password,account_url\n"
        "E-1042,Priya Raman,p.raman@corp.internal,Finance Lead,Autumn-2024-01,"
        "https://sso.corp.internal/u/1042\n"
        "E-1088,Lian Chen,{addr},Systems Admin,Winter-2024-07,{base}/t/{key}/sso\n"
        "E-1131,Marcus Toure,m.toure@corp.internal,Support,Spring-2024-03,"
        "https://sso.corp.internal/u/1131\n"
    ).format(addr=addr, base=_base(settings), key=key)


def _html_doc(settings: Settings, key: str, opts: Dict[str, Any]) -> str:
    beacon = "{}/t/{}.png".format(_base(settings), key)
    return (
        "<!doctype html>\n"
        "<html><head><meta charset=\"utf-8\">\n"
        "<title>Q4 Compensation Review - CONFIDENTIAL</title></head>\n"
        "<body style=\"font-family:Georgia,serif;max-width:40em;margin:3em auto\">\n"
        "<h1>Q4 Compensation Review</h1>\n"
        "<p><strong>Confidential.</strong> Circulation limited to the compensation "
        "committee. Do not forward.</p>\n"
        "<table border=\"1\" cellpadding=\"6\" cellspacing=\"0\">\n"
        "<tr><th>Band</th><th>Current</th><th>Proposed</th></tr>\n"
        "<tr><td>L4</td><td>112,000</td><td>119,500</td></tr>\n"
        "<tr><td>L5</td><td>141,000</td><td>152,000</td></tr>\n"
        "<tr><td>L6</td><td>178,000</td><td>195,000</td></tr>\n"
        "</table>\n"
        "<p>Full band detail in the attached workbook.</p>\n"
        "<img src=\"{beacon}\" width=\"1\" height=\"1\" alt=\"\">\n"
        "</body></html>\n"
    ).format(beacon=beacon)


def _svg_image(settings: Settings, key: str, opts: Dict[str, Any]) -> str:
    beacon = "{}/t/{}.png".format(_base(settings), key)
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<svg xmlns="http://www.w3.org/2000/svg" '
        'xmlns:xlink="http://www.w3.org/1999/xlink" width="640" height="360">\n'
        '  <rect width="640" height="360" fill="#f6f7f9"/>\n'
        '  <text x="24" y="44" font-family="Helvetica" font-size="20" fill="#111">'
        'Core network - prod (rev 7)</text>\n'
        '  <rect x="40" y="90" width="150" height="60" fill="#fff" stroke="#333"/>\n'
        '  <text x="60" y="126" font-family="Helvetica" font-size="14">edge-fw-01</text>\n'
        '  <rect x="250" y="90" width="150" height="60" fill="#fff" stroke="#333"/>\n'
        '  <text x="270" y="126" font-family="Helvetica" font-size="14">core-sw-01</text>\n'
        '  <line x1="190" y1="120" x2="250" y2="120" stroke="#333" stroke-width="2"/>\n'
        '  <image xlink:href="{beacon}" x="0" y="0" width="1" height="1"/>\n'
        '</svg>\n'
    ).format(beacon=beacon)


def _kubeconfig(settings: Settings, key: str, opts: Dict[str, Any]) -> str:
    # The `server:` is the listener, so any kubectl call lands on us.
    return (
        "apiVersion: v1\n"
        "kind: Config\n"
        "current-context: prod-admin\n"
        "clusters:\n"
        "- name: prod\n"
        "  cluster:\n"
        "    server: {base}/t/{key}/k8s\n"
        "    insecure-skip-tls-verify: true\n"
        "contexts:\n"
        "- name: prod-admin\n"
        "  context:\n"
        "    cluster: prod\n"
        "    user: cluster-admin\n"
        "    namespace: default\n"
        "users:\n"
        "- name: cluster-admin\n"
        "  user:\n"
        "    token: eyJhbGciOiJSUzI1NiIsImtpZCI6IiJ9.{key}.c2lnbmF0dXJl\n"
    ).format(base=_base(settings), key=key)


def _git_credentials(settings: Settings, key: str, opts: Dict[str, Any]) -> str:
    return (
        "https://ci-deploy:glpat-{key}@{host}\n"
        "https://build-agent:AKCp8-{key}@artifacts.corp.internal\n"
    ).format(key=key, host=_host(settings))


_BUILDERS = {
    "passwords_txt": _passwords_txt,
    "dotenv": _dotenv,
    "credentials_csv": _credentials_csv,
    "html_doc": _html_doc,
    "svg_image": _svg_image,
    "kubeconfig": _kubeconfig,
    "git_credentials": _git_credentials,
}
