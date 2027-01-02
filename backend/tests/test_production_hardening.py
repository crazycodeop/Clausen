"""Targeted security & production-hardening regression tests."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.core.config import Settings, settings
from app.core.middleware import _WEBDAV_TOKEN_PATH_RE
from app.core.security import (
    decrypt_aes_gcm,
    encrypt_aes_gcm,
    validate_password_policy,
)
from app.core.exceptions import AppError, AuthenticationError
from app.modules.documents.service import _sanitize_filename


# ---------------------------------------------------------------------------
# Production configuration fail-fast validation
# ---------------------------------------------------------------------------

class TestProductionConfigValidation:
    def _valid_prod_kwargs(self) -> dict:
        return {
            "environment": "production",
            "jwt_secret_key": "a" * 48,
            "integration_encryption_key": "b" * 48,
            "internal_cron_secret": "c" * 24,
            "s3_access_key_id": "prod_access_key_12345",
            "s3_secret_access_key": "prod_secret_key_67890",
            "database_url": "postgresql+psycopg://app_user:strong_prod_pw@db.internal:5432/clm",
            "cors_origins": ["https://app.clausen.example"],
            "cookie_secure": True,
        }

    def test_valid_production_config_passes(self):
        cfg = Settings(**self._valid_prod_kwargs())
        assert cfg.environment == "production"

    def test_production_rejects_dev_defaults(self):
        with pytest.raises(ValidationError, match="Unsafe production configuration"):
            Settings(environment="production")

    def test_production_rejects_insecure_cookies(self):
        kw = self._valid_prod_kwargs()
        kw["cookie_secure"] = False
        with pytest.raises(ValidationError, match="COOKIE_SECURE"):
            Settings(**kw)

    def test_production_rejects_wildcard_cors(self):
        kw = self._valid_prod_kwargs()
        kw["cors_origins"] = ["*"]
        with pytest.raises(ValidationError, match="CORS_ORIGINS"):
            Settings(**kw)

    def test_production_rejects_minioadmin_storage_creds(self):
        kw = self._valid_prod_kwargs()
        kw["s3_access_key_id"] = "minioadmin"
        with pytest.raises(ValidationError, match="S3_ACCESS_KEY_ID"):
            Settings(**kw)

    def test_production_rejects_dev_database_password(self):
        kw = self._valid_prod_kwargs()
        kw["database_url"] = "postgresql+psycopg://clm_admin:clm_dev_password@db:5432/clm"
        with pytest.raises(ValidationError, match="DATABASE_URL"):
            Settings(**kw)

    def test_samesite_none_requires_secure_cookie_even_in_staging(self):
        kw = self._valid_prod_kwargs()
        kw["environment"] = "staging"
        kw["cookie_secure"] = False
        kw["cookie_samesite"] = "none"
        with pytest.raises(ValidationError, match="COOKIE_SECURE"):
            Settings(**kw)


# ---------------------------------------------------------------------------
# Encryption key rotation
# ---------------------------------------------------------------------------

class TestEncryptionKeyRotation:
    def test_decrypt_succeeds_after_key_rotation(self, monkeypatch):
        old_key = "old-rotation-key-at-least-32-bytes!!"
        new_key = "new-rotation-key-at-least-32-bytes!!"

        monkeypatch.setattr(settings, "integration_encryption_key", old_key)
        monkeypatch.setattr(settings, "integration_encryption_previous_keys", "")
        ciphertext = encrypt_aes_gcm("top-secret-docusign-jwt", aad="org-1")

        # Rotate active key while retaining old key for decryption
        monkeypatch.setattr(settings, "integration_encryption_key", new_key)
        monkeypatch.setattr(settings, "integration_encryption_previous_keys", old_key)
        assert decrypt_aes_gcm(ciphertext, aad="org-1") == "top-secret-docusign-jwt"

        # Without previous key, decryption fails safely
        monkeypatch.setattr(settings, "integration_encryption_previous_keys", "")
        with pytest.raises(AuthenticationError):
            decrypt_aes_gcm(ciphertext, aad="org-1")


# ---------------------------------------------------------------------------
# Central password policy
# ---------------------------------------------------------------------------

class TestPasswordPolicy:
    @pytest.mark.parametrize("bad", ["short", "password123", "aaaaaaaaaaaa", "   "])
    def test_rejects_weak_passwords(self, bad):
        with pytest.raises(AppError) as exc:
            validate_password_policy(bad)
        assert exc.value.code == "WEAK_PASSWORD"

    def test_accepts_strong_passphrase(self):
        validate_password_policy("Clausen-Legal-2027-Vault!")


# ---------------------------------------------------------------------------
# Log redaction & filename path-traversal safety
# ---------------------------------------------------------------------------

class TestLogRedactionAndFilenames:
    def test_webdav_token_redacted_in_logged_path(self):
        raw_path = "/api/v1/webdav/secretOpaqueToken_12345/MasterAgreement.docx"
        scrubbed = _WEBDAV_TOKEN_PATH_RE.sub(r"\1[REDACTED]", raw_path)
        assert "secretOpaqueToken_12345" not in scrubbed
        assert scrubbed == "/api/v1/webdav/[REDACTED]/MasterAgreement.docx"

    @pytest.mark.parametrize(
        "raw,expected_safe",
        [
            ("../../etc/passwd", "passwd"),
            ("..\\..\\secret.docx", "secret.docx"),
            ("...hidden..file.pdf", "hidden.file.pdf"),
            ("   ", "document.bin"),
        ],
    )
    def test_sanitize_filename_blocks_traversal(self, raw, expected_safe):
        out = _sanitize_filename(raw)
        assert ".." not in out
        assert "/" not in out
        assert "\\" not in out
        assert out == expected_safe
