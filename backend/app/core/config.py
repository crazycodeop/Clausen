from typing import Literal

from pydantic import Field, computed_field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_DEV_JWT_DEFAULT = "dev-only-change-me-jwt-secret-key-min-32-chars"
_DEV_ENC_DEFAULT = "dev-only-32-byte-key-change-me!!"
_DEV_CRON_DEFAULT = "dev-only-internal-cron-secret"
_WEAK_SECRET_MARKERS = ("dev-only", "change-me", "changeme", "secret", "example", "minioadmin")


class Settings(BaseSettings):
    """Application settings loaded from environment variables (platform-agnostic)."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_name: str = "Clausen"
    environment: Literal["development", "staging", "production", "test"] = "development"
    log_level: str = "INFO"

    runtime_mode: Literal["full", "hosted_light"] = "full"
    capability_heavy_doc_processing: bool = True

    api_v1_prefix: str = "/api/v1"
    public_api_url: str = "http://localhost:8000"
    cors_origins: list[str] = Field(default_factory=lambda: ["http://localhost:3000"])
    frontend_url: str = "http://localhost:3000"

    jwt_secret_key: str = _DEV_JWT_DEFAULT
    jwt_access_token_expire_minutes: int = 15
    jwt_refresh_token_expire_days: int = 30
    cookie_secure: bool = False
    cookie_samesite: Literal["lax", "strict", "none"] = "lax"
    refresh_cookie_name: str = "clausen_refresh_token"
    integration_encryption_key: str = _DEV_ENC_DEFAULT
    # Optional comma-separated list of retired keys kept strictly for decryption during rotation
    integration_encryption_previous_keys: str = ""
    internal_cron_secret: str = _DEV_CRON_DEFAULT

    google_client_id: str | None = None
    google_client_secret: str | None = None
    google_redirect_uri: str = "http://localhost:3000/auth/google/callback"

    database_url: str = "postgresql+psycopg://clm_admin:clm_dev_password@localhost:5432/clm_db"
    db_pool_size: int = 3
    db_max_overflow: int = 3
    db_pool_timeout: int = 15
    db_pool_recycle: int = 300
    db_connect_timeout: int = 10
    db_retry_attempts: int = 3

    # Redis is optional and deferred in initial Railway Free deployments.
    # Leave unset (None) to auto-enable in 'full' mode when REDIS_URL is provided.
    redis_enabled: bool | None = None
    redis_url: str | None = None
    celery_broker_url: str | None = None
    celery_result_backend: str | None = None

    # Persistent object storage (S3-compatible: Railway Buckets, R2, S3, B2, RustFS).
    storage_backend: Literal["s3"] = "s3"
    s3_endpoint_url: str | None = "http://localhost:9000"
    s3_public_endpoint_url: str | None = "http://localhost:9000"
    s3_access_key_id: str = "minioadmin"
    s3_secret_access_key: str = "minioadmin"
    s3_bucket_name: str = "clm-documents"
    s3_region: str = "us-east-1"

    email_provider: Literal["smtp", "resend", "brevo"] = "smtp"
    smtp_host: str = "mailpit"
    smtp_port: int = 1025
    smtp_username: str | None = None
    smtp_password: str | None = None
    smtp_use_tls: bool = False
    resend_api_key: str | None = None
    brevo_api_key: str | None = None
    email_from_address: str = "noreply@clausen.app"
    email_from_name: str = "Clausen"

    # WebDAV editing session defaults
    webdav_token_ttl_minutes: int = 120
    webdav_lock_timeout_seconds: int = 1800
    webdav_max_upload_bytes: int = 25 * 1024 * 1024

    ai_default_llm_provider: str = "groq"
    ai_default_chat_model: str = "openai/gpt-oss-20b"
    ai_default_extraction_model: str = "openai/gpt-oss-120b"
    ai_default_embedding_provider: str | None = None
    ai_default_embedding_model: str | None = None
    groq_api_key: str | None = None

    @computed_field
    @property
    def is_redis_configured(self) -> bool:
        """True when Redis is enabled (or implicit in full mode) and a URL is configured."""
        if self.redis_enabled is False:
            return False
        if self.redis_enabled is True:
            return bool(self.redis_url)
        return bool(self.runtime_mode == "full" and self.redis_url)

    @computed_field
    @property
    def is_celery_enabled(self) -> bool:
        """Celery workers are active only in full runtime mode with Redis broker."""
        return bool(
            self.runtime_mode == "full" and self.is_redis_configured and self.celery_broker_url
        )

    @model_validator(mode="after")
    def validate_production_security(self) -> "Settings":
        """Fail fast at startup when production/staging uses weak, missing, or dev secrets."""
        if self.environment not in ("production", "staging"):
            return self

        problems: list[str] = []

        if (
            not self.jwt_secret_key
            or self.jwt_secret_key == _DEV_JWT_DEFAULT
            or len(self.jwt_secret_key) < 32
            or "dev-only" in self.jwt_secret_key.lower()
            or "change-me" in self.jwt_secret_key.lower()
        ):
            problems.append("JWT_SECRET_KEY must be a unique strong secret (>= 32 chars).")

        if (
            not self.integration_encryption_key
            or self.integration_encryption_key == _DEV_ENC_DEFAULT
            or len(self.integration_encryption_key) < 32
            or "dev-only" in self.integration_encryption_key.lower()
            or "change-me" in self.integration_encryption_key.lower()
        ):
            problems.append(
                "INTEGRATION_ENCRYPTION_KEY must be a unique strong key (>= 32 chars)."
            )

        if (
            not self.internal_cron_secret
            or self.internal_cron_secret == _DEV_CRON_DEFAULT
            or len(self.internal_cron_secret) < 16
            or "dev-only" in self.internal_cron_secret.lower()
        ):
            problems.append("INTERNAL_CRON_SECRET must be set to a strong secret (>= 16 chars).")

        if self.s3_access_key_id.lower() in _WEAK_SECRET_MARKERS or self.s3_secret_access_key.lower() in _WEAK_SECRET_MARKERS:
            problems.append("S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY must not use default dev credentials.")

        if "clm_dev_password" in self.database_url:
            problems.append("DATABASE_URL must not use the default development password.")

        if "*" in self.cors_origins:
            problems.append("CORS_ORIGINS must not contain '*' when credentials are enabled.")

        if self.environment == "production" and not self.cookie_secure:
            problems.append("COOKIE_SECURE must be true in production.")

        if self.cookie_samesite == "none" and not self.cookie_secure:
            problems.append("COOKIE_SECURE must be true when COOKIE_SAMESITE='none'.")

        if problems:
            raise ValueError(
                f"Unsafe {self.environment} configuration: " + " ".join(problems)
            )
        return self


def get_settings() -> Settings:
    """Return validated application settings instance."""
    return Settings()


settings = get_settings()
