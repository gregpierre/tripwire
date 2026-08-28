"""Runtime configuration, read once from the environment.

Everything here has a safe local-dev default so the whole stack runs with
`uvicorn backend.main:app` and zero AWS credentials. Anything that is a real
secret (signing key, alert channel credentials) has *no* default and the app
refuses to start in production mode without it.
"""

from __future__ import annotations

import os
import secrets
from dataclasses import dataclass, field
from typing import List, Optional


def _load_dotenv(path: Optional[str] = None) -> None:
    """Load a local `.env` into the environment for development.

    Deliberately hand-rolled rather than a dependency: it is fifteen lines,
    and it must never override a variable that is already set — in AWS the
    real configuration comes from the Lambda environment, and a stray .env
    inside a deployment package silently overriding it would be a genuinely
    horrible bug to chase.
    """
    path = path or os.environ.get("TRIPWIRE_ENV_FILE", ".env")
    try:
        with open(path, "r", encoding="utf-8") as handle:
            lines = handle.readlines()
    except OSError:
        return
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key, value = key.strip(), value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


def _env(name: str, default: Optional[str] = None) -> Optional[str]:
    value = os.environ.get(name)
    if value is None or value == "":
        return default
    return value


def _env_bool(name: str, default: bool = False) -> bool:
    raw = _env(name)
    if raw is None:
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def _env_int(name: str, default: int) -> int:
    raw = _env(name)
    if raw is None:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def _env_list(name: str, default: Optional[List[str]] = None) -> List[str]:
    raw = _env(name)
    if raw is None:
        return list(default or [])
    return [item.strip() for item in raw.split(",") if item.strip()]


@dataclass
class Settings:
    # --- deployment -------------------------------------------------------
    env: str = field(default_factory=lambda: _env("TRIPWIRE_ENV", "dev"))

    # Public origin the *listeners* are served from. This is what gets baked
    # into every generated token, so it must be the attacker-facing hostname
    # (API Gateway custom domain / CloudFront), not the management API.
    listener_base_url: str = field(
        default_factory=lambda: (_env("TRIPWIRE_LISTENER_BASE_URL", "http://localhost:8000") or "").rstrip("/")
    )
    # Domain used for honey email addresses and DNS tokens.
    canary_domain: str = field(default_factory=lambda: _env("TRIPWIRE_CANARY_DOMAIN", "localhost") or "localhost")
    # Where Person B's dashboard is served. Only used to build deep links in
    # alerts, so it is safe to leave unset.
    dashboard_url: str = field(
        default_factory=lambda: (_env("TRIPWIRE_DASHBOARD_URL", "") or "").rstrip("/")
    )

    # --- AWS canary credentials -------------------------------------------
    # "live" provisions real, permission-less IAM users so CloudTrail can
    # actually see the key being used. "simulated" generates a realistic
    # string that will never fire — demos only. See tokens/aws_canary.py.
    aws_token_mode: str = field(default_factory=lambda: _env("TRIPWIRE_AWS_TOKEN_MODE", "simulated") or "simulated")
    canary_boundary_arn: Optional[str] = field(default_factory=lambda: _env("TRIPWIRE_CANARY_BOUNDARY_ARN"))

    # --- storage ----------------------------------------------------------
    # "sqlite" for local/dev and small self-hosted installs, "dynamodb" for the
    # serverless deployment.
    store_backend: str = field(default_factory=lambda: _env("TRIPWIRE_STORE", "sqlite") or "sqlite")
    sqlite_path: str = field(default_factory=lambda: _env("TRIPWIRE_SQLITE_PATH", "./tripwire.db") or "./tripwire.db")
    dynamodb_table: str = field(default_factory=lambda: _env("TRIPWIRE_DDB_TABLE", "tripwire") or "tripwire")
    aws_region: str = field(default_factory=lambda: _env("AWS_REGION", "us-east-1") or "us-east-1")

    # --- auth (management API) -------------------------------------------
    # Person B wires the dashboard to Cognito; set the pool and we verify the
    # RS256 JWT against its JWKS. Unset + dev env falls back to a static token
    # so the backend is usable before auth exists.
    cognito_user_pool_id: Optional[str] = field(default_factory=lambda: _env("TRIPWIRE_COGNITO_USER_POOL_ID"))
    cognito_client_id: Optional[str] = field(default_factory=lambda: _env("TRIPWIRE_COGNITO_CLIENT_ID"))
    dev_api_token: Optional[str] = field(default_factory=lambda: _env("TRIPWIRE_DEV_API_TOKEN"))
    dev_owner_id: str = field(default_factory=lambda: _env("TRIPWIRE_DEV_OWNER_ID", "dev-owner") or "dev-owner")
    cors_origins: List[str] = field(default_factory=lambda: _env_list("TRIPWIRE_CORS_ORIGINS", ["http://localhost:5173"]))

    # --- signing ----------------------------------------------------------
    # Used to sign outbound webhooks and to derive per-token ingest secrets.
    # Prefer the SSM parameter: a Lambda environment variable is readable by
    # anyone holding lambda:GetFunctionConfiguration, which is a much wider
    # circle than the handful of roles allowed to decrypt this parameter.
    signing_key: str = field(default_factory=lambda: _env("TRIPWIRE_SIGNING_KEY") or "")
    signing_key_ssm_param: Optional[str] = field(
        default_factory=lambda: _env("TRIPWIRE_SIGNING_KEY_SSM_PARAM")
    )

    # --- enrichment -------------------------------------------------------
    geoip_provider: str = field(default_factory=lambda: _env("TRIPWIRE_GEOIP_PROVIDER", "none") or "none")
    geoip_token: Optional[str] = field(default_factory=lambda: _env("TRIPWIRE_GEOIP_TOKEN"))
    geoip_timeout_s: float = field(default_factory=lambda: float(_env("TRIPWIRE_GEOIP_TIMEOUT", "2.0") or 2.0))
    # Number of proxies in front of the listener whose X-Forwarded-For entries
    # we trust. Getting this wrong is how you end up geolocating your own CDN.
    trusted_proxy_hops: int = field(default_factory=lambda: _env_int("TRIPWIRE_TRUSTED_PROXY_HOPS", 1))

    # --- alerting ---------------------------------------------------------
    alert_from_email: Optional[str] = field(default_factory=lambda: _env("TRIPWIRE_ALERT_FROM_EMAIL"))
    ses_configuration_set: Optional[str] = field(default_factory=lambda: _env("TRIPWIRE_SES_CONFIG_SET"))
    smtp_host: Optional[str] = field(default_factory=lambda: _env("TRIPWIRE_SMTP_HOST"))
    smtp_port: int = field(default_factory=lambda: _env_int("TRIPWIRE_SMTP_PORT", 587))
    smtp_user: Optional[str] = field(default_factory=lambda: _env("TRIPWIRE_SMTP_USER"))
    smtp_password: Optional[str] = field(default_factory=lambda: _env("TRIPWIRE_SMTP_PASSWORD"))
    sns_sender_id: Optional[str] = field(default_factory=lambda: _env("TRIPWIRE_SNS_SENDER_ID"))
    # When set, the listener hands alerts to SQS instead of sending them
    # itself. This is what lets the internet-facing Lambda run without any
    # permission to send email or SMS — see docs/IAM.md.
    alert_queue_url: Optional[str] = field(default_factory=lambda: _env("TRIPWIRE_ALERT_QUEUE_URL"))
    alert_timeout_s: float = field(default_factory=lambda: float(_env("TRIPWIRE_ALERT_TIMEOUT", "5.0") or 5.0))
    alert_max_attempts: int = field(default_factory=lambda: _env_int("TRIPWIRE_ALERT_MAX_ATTEMPTS", 3))

    # --- noise control ----------------------------------------------------
    # Repeat alerts for the same token are collapsed for this many seconds.
    alert_cooldown_s: int = field(default_factory=lambda: _env_int("TRIPWIRE_ALERT_COOLDOWN", 300))
    # Events whose severity lands below this are stored but never paged on.
    alert_min_severity: int = field(default_factory=lambda: _env_int("TRIPWIRE_ALERT_MIN_SEVERITY", 40))
    # Gap that ends an incident when reconstructing the attack timeline.
    incident_gap_s: int = field(default_factory=lambda: _env_int("TRIPWIRE_INCIDENT_GAP", 1800))

    @property
    def is_prod(self) -> bool:
        return self.env.lower() in ("prod", "production")

    def validate(self) -> None:
        """Fail loudly at boot rather than quietly at 3am."""
        if not self.signing_key and self.signing_key_ssm_param:
            self.signing_key = _load_ssm_parameter(self.signing_key_ssm_param, self.aws_region)
        if not self.signing_key:
            if self.is_prod:
                raise RuntimeError(
                    "TRIPWIRE_SIGNING_KEY is required in production. "
                    "Generate one with: python -c 'import secrets;print(secrets.token_urlsafe(48))'"
                )
            # Dev: ephemeral key. Outbound webhook signatures won't survive a
            # restart, which is fine locally and unusable in prod (hence above).
            self.signing_key = secrets.token_urlsafe(48)
        if self.aws_token_mode not in ("simulated", "live"):
            raise RuntimeError("TRIPWIRE_AWS_TOKEN_MODE must be 'simulated' or 'live'")
        if self.aws_token_mode == "live" and not self.canary_boundary_arn:
            raise RuntimeError(
                "TRIPWIRE_AWS_TOKEN_MODE=live requires TRIPWIRE_CANARY_BOUNDARY_ARN. "
                "Without the deny-all permissions boundary the generated keys would be "
                "real credentials with default permissions."
            )
        if self.is_prod:
            if self.dev_api_token:
                raise RuntimeError("TRIPWIRE_DEV_API_TOKEN must not be set in production; use Cognito.")
            if not self.cognito_user_pool_id:
                raise RuntimeError("TRIPWIRE_COGNITO_USER_POOL_ID is required in production.")
            if self.listener_base_url.startswith("http://"):
                raise RuntimeError("Listener base URL must be https in production.")


def _load_ssm_parameter(name: str, region: str) -> str:
    """Read a SecureString at cold start. On Lambda this happens once per
    container, so the cost is a single API call per container lifetime."""
    import boto3

    client = boto3.client("ssm", region_name=region)
    return client.get_parameter(Name=name, WithDecryption=True)["Parameter"]["Value"]


_settings: Optional[Settings] = None


def get_settings() -> Settings:
    global _settings
    if _settings is None:
        _load_dotenv()
        s = Settings()
        s.validate()
        _settings = s
    return _settings


def reset_settings() -> None:
    """Test hook: drop the cached settings so env changes take effect."""
    global _settings
    _settings = None
