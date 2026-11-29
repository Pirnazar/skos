"""Application settings. All secrets come from environment variables — never from source code."""

from __future__ import annotations

from functools import lru_cache
from typing import Annotated, Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

Environment = Literal["development", "test", "staging", "production"]
CsvList = Annotated[list[str], NoDecode]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # ── General ──────────────────────────────────────────────────────────────
    app_env: Environment = "development"
    app_name: str = "SKOS API"
    api_prefix: str = "/api/v1"
    debug: bool = False
    log_level: str = "INFO"
    log_json: bool = True
    # Business timezone used for "today" in dashboards. Storage is always UTC.
    business_timezone: str = "Europe/Moscow"
    public_site_url: str = "http://localhost:3000"
    # Swagger UI / ReDoc / openapi.json. In production keep them off (or behind nginx allowlist); the schema for
    # client generation is exported offline with `python -m scripts.export_openapi`.
    api_docs_enabled: bool = True

    # ── Security ─────────────────────────────────────────────────────────────
    secret_key: str = Field(default="", description="JWT signing key, >= 32 chars")
    # Fernet key for encrypting secrets at rest. Generate: scripts/generate_keys.py
    data_encryption_key: str = ""
    jwt_algorithm: str = "HS256"
    jwt_issuer: str = "skos-api"
    access_token_ttl_minutes: int = 15
    admin_access_token_ttl_minutes: int = 10
    refresh_token_ttl_days: int = 30
    admin_refresh_token_ttl_hours: int = 12
    cors_allow_origins: CsvList = Field(default_factory=lambda: ["http://localhost:3000"])
    max_request_body_bytes: int = 1_048_576
    max_upload_bytes: int = 10 * 1_048_576
    rate_limit_enabled: bool = True
    rate_limit_backend: Literal["redis", "memory"] = "redis"
    storefront_api_key: str = ""  # optional X-Storefront-Key for the Next.js BFF
    # Comma-separated CIDRs allowed to call payment webhooks (provider docs). Empty = no IP filter.
    yookassa_webhook_ip_allowlist: CsvList = Field(
        default_factory=lambda: [
            "185.71.76.0/27",
            "185.71.77.0/27",
            "77.75.153.0/25",
            "77.75.156.11/32",
            "77.75.156.35/32",
            "77.75.154.128/25",
            "2a02:5180::/32",
        ]
    )

    # ── Infrastructure ───────────────────────────────────────────────────────
    database_url: str = "postgresql+asyncpg://skos:skos@localhost:5432/skos"
    database_pool_size: int = 10
    database_echo: bool = False
    redis_url: str = "redis://localhost:6379/0"
    celery_broker_url: str = ""
    storage_backend: Literal["s3", "memory"] = "s3"
    s3_endpoint_url: str = "http://localhost:9000"
    s3_region: str = "ru-central1"
    s3_access_key: str = ""
    s3_secret_key: str = ""
    s3_bucket: str = "skos-media"
    media_public_base_url: str = "http://localhost:9000/skos-media"

    # ── Commerce ─────────────────────────────────────────────────────────────
    enabled_markets: CsvList = Field(default_factory=lambda: ["RU"])
    default_market: str = "RU"
    default_locale: str = "ru"
    reservation_ttl_minutes: int = 30
    offline_order_reservation_hours: int = 72
    return_window_days: int = 7
    max_cart_lines: int = 50
    max_line_quantity: int = 99
    low_stock_threshold: int = 3
    marking_enforcement: bool = True

    # ── Integrations (all disabled unless explicitly configured) ─────────────
    payment_mock_enabled: bool = False
    yookassa_shop_id: str = ""
    yookassa_secret_key: str = ""
    yookassa_send_receipt: bool = False
    tbank_terminal_key: str = ""
    tbank_password: str = ""
    payment_return_url: str = "http://localhost:3000/ru/order/success"
    email_backend: Literal["smtp", "console", "disabled"] = "console"
    smtp_host: str = "localhost"
    smtp_port: int = 1025
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_use_tls: bool = False
    email_from: str = "SKOS <no-reply@skos.example>"
    sms_backend: Literal["disabled"] = "disabled"
    cdek_client_id: str = ""
    cdek_client_secret: str = ""
    chestny_znak_token: str = ""

    # ── Virtual wardrobe / AI try-on (docs/virtual-wardrobe.md) ──────────────
    # Server-side only. Without a key the FASHN provider reports "unavailable"; outfit building still works.
    fashn_api_key: str = ""
    fashn_base_url: str = "https://api.fashn.ai/v1"
    # celery — production worker queue; inline — background task inside the API process (local dev / tests).
    try_on_executor: Literal["celery", "inline"] = "celery"
    # Hard ceiling for one provider job (submit + polling), seconds.
    try_on_job_timeout_seconds: int = Field(180, ge=30, le=900)
    # Private bucket for customer photos and results (no anonymous read). The media bucket is public-read, so
    # try-on files never go there: without this setting photo uploads answer 503 integration_not_configured.
    s3_private_bucket: str = ""
    # Lifetime of signed links to private try-on files, seconds.
    try_on_signed_url_ttl_seconds: int = Field(600, ge=60, le=3600)

    @field_validator("cors_allow_origins", "enabled_markets", "yookassa_webhook_ip_allowlist", mode="before")
    @classmethod
    def _split_csv(cls, value: object) -> object:
        if isinstance(value, str):
            return [item.strip() for item in value.split(",") if item.strip()]
        return value

    @model_validator(mode="after")
    def _validate_security(self) -> Settings:
        if self.app_env in ("production", "staging"):
            if len(self.secret_key) < 32:
                raise ValueError("SECRET_KEY must be set to at least 32 characters outside development")
            if self.payment_mock_enabled:
                raise ValueError("PAYMENT_MOCK_ENABLED is forbidden in production/staging")
            if self.storage_backend == "memory":
                raise ValueError("STORAGE_BACKEND=memory is forbidden in production/staging")
            if "*" in self.cors_allow_origins:
                raise ValueError("Wildcard CORS origin is forbidden in production/staging")
            if self.debug:
                raise ValueError("DEBUG must be false in production/staging")
            if not self.data_encryption_key:
                raise ValueError("DATA_ENCRYPTION_KEY must be set outside development")
            if self.try_on_executor == "inline":
                raise ValueError("TRY_ON_EXECUTOR=inline is for development only; use the Celery worker")
        elif not self.secret_key:
            # Development convenience only — tokens become invalid on every restart.
            import secrets

            self.secret_key = secrets.token_urlsafe(48)
        if self.default_market not in self.enabled_markets:
            raise ValueError("DEFAULT_MARKET must be one of ENABLED_MARKETS")
        return self

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"

    @property
    def broker_url(self) -> str:
        return self.celery_broker_url or self.redis_url


@lru_cache
def get_settings() -> Settings:
    return Settings()
