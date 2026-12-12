from typing import Literal

from pydantic import Field, computed_field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_name: str = "PactForge CLM"
    environment: Literal["development", "staging", "production", "test"] = "development"
    log_level: str = "INFO"

    runtime_mode: Literal["full", "hosted_light"] = "full"
    capability_heavy_doc_processing: bool = True

    api_v1_prefix: str = "/api/v1"
    cors_origins: list[str] = Field(default_factory=lambda: ["http://localhost:3000"])
    frontend_url: str = "http://localhost:3000"

    jwt_secret_key: str = "dev-only-change-me-jwt-secret-key-min-32-chars"
    jwt_access_token_expire_minutes: int = 15
    jwt_refresh_token_expire_days: int = 30
    cookie_secure: bool = False
    cookie_samesite: Literal["lax", "strict", "none"] = "lax"
    refresh_cookie_name: str = "pactforge_refresh_token"
    integration_encryption_key: str = "dev-only-32-byte-key-change-me!!"
    internal_cron_secret: str = "dev-only-internal-cron-secret"

    google_client_id: str | None = None
    google_client_secret: str | None = None
    google_redirect_uri: str = "http://localhost:3000/auth/google/callback"

    database_url: str = "postgresql+psycopg://clm_admin:clm_dev_password@localhost:5432/clm_db"
    db_pool_size: int = 5
    db_max_overflow: int = 5

    redis_url: str = "redis://localhost:6379/0"
    celery_broker_url: str = "redis://localhost:6379/1"
    celery_result_backend: str = "redis://localhost:6379/2"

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
    email_from_address: str = "noreply@pactforge.local"
    email_from_name: str = "PactForge CLM"

    ai_default_llm_provider: str = "groq"
    ai_default_chat_model: str = "openai/gpt-oss-20b"
    ai_default_extraction_model: str = "openai/gpt-oss-120b"
    ai_default_embedding_provider: str | None = None
    ai_default_embedding_model: str | None = None

    @computed_field
    @property
    def is_celery_enabled(self) -> bool:
        """Celery workers are active only in full runtime mode."""
        return self.runtime_mode == "full"


def get_settings() -> Settings:
    """Return validated application settings instance."""
    return Settings()


settings = get_settings()
