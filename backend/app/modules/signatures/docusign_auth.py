"""DocuSign JWT Grant authentication with automatic encrypted token refresh."""

import json
import time
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import quote

import httpx
import jwt
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.security import encrypt_aes_gcm
from app.modules.integrations.models import IntegrationCredential


def _auth_host(environment: str = "sandbox") -> str:
    return "account.docusign.com" if environment == "production" else "account-d.docusign.com"


def build_jwt_consent_url(
    *,
    integration_key: str,
    environment: str = "sandbox",
    redirect_uri: str = "http://localhost:3000/integrations",
) -> str:
    host = _auth_host(environment)
    return (
        f"https://{host}/oauth/auth"
        f"?response_type=token"
        f"&scope={quote('signature impersonation')}"
        f"&client_id={quote(integration_key.strip())}"
        f"&redirect_uri={quote(redirect_uri)}"
    )


def _normalize_pem(raw_key: str) -> str:
    key = raw_key.strip().replace("\\n", "\n")
    if "BEGIN" not in key:
        raise AppError(
            "Paste the full RSA Private Key in PEM format (including BEGIN/END lines).",
            code="DOCUSIGN_INVALID_PRIVATE_KEY",
            status_code=422,
        )
    return key


async def mint_docusign_jwt_token(
    *,
    integration_key: str,
    user_id: str,
    private_key_pem: str,
    environment: str = "sandbox",
    redirect_uri: str = "http://localhost:3000/integrations",
) -> tuple[str, int]:
    """Exchange a signed RS256 JWT assertion for a fresh DocuSign access token."""
    host = _auth_host(environment)
    now = int(time.time())
    pem = _normalize_pem(private_key_pem)

    try:
        assertion = jwt.encode(
            {
                "iss": integration_key.strip(),
                "sub": user_id.strip(),
                "aud": host,
                "iat": now,
                "exp": now + 3600,
                "scope": "signature impersonation",
            },
            pem,
            algorithm="RS256",
        )
    except Exception as exc:
        raise AppError(
            f"Could not sign DocuSign JWT with the provided RSA private key: {exc}",
            code="DOCUSIGN_INVALID_PRIVATE_KEY",
            status_code=422,
        ) from exc

    token_url = f"https://{host}/oauth/token"
    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.post(
            token_url,
            data={
                "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
                "assertion": assertion,
            },
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )

    if resp.status_code != 200:
        detail = resp.text[:300]
        err_code = ""
        try:
            err_json = resp.json()
            err_code = str(err_json.get("error") or "")
            detail = str(err_json.get("error_description") or err_code or detail)
        except Exception:
            pass
        if err_code == "consent_required":
            consent_url = build_jwt_consent_url(
                integration_key=integration_key,
                environment=environment,
                redirect_uri=redirect_uri,
            )
            raise AppError(
                f"One-time DocuSign consent required. Open this URL, click Allow Access, "
                f"then save again: {consent_url}",
                code="DOCUSIGN_CONSENT_REQUIRED",
                status_code=400,
            )
        raise AppError(
            f"DocuSign JWT token exchange failed ({resp.status_code}): {detail}",
            code="DOCUSIGN_JWT_FAILED",
            status_code=502,
        )

    data = resp.json()
    access_token = data.get("access_token")
    if not access_token:
        raise AppError(
            "DocuSign returned no access_token for JWT assertion.",
            code="DOCUSIGN_JWT_FAILED",
            status_code=502,
        )
    expires_in = int(data.get("expires_in") or 3600)
    return str(access_token), expires_in


def _needs_refresh(payload: dict[str, Any]) -> bool:
    if not payload.get("access_token"):
        return True
    exp_raw = payload.get("token_expires_at")
    if not exp_raw:
        return True
    try:
        exp_dt = datetime.fromisoformat(str(exp_raw).replace("Z", "+00:00"))
        if exp_dt.tzinfo is None:
            exp_dt = exp_dt.replace(tzinfo=UTC)
        # Refresh 5 minutes before actual expiry so requests never hit 401 mid-flight.
        return exp_dt <= datetime.now(UTC) + timedelta(minutes=5)
    except Exception:
        return True


async def ensure_fresh_docusign_credentials(
    db: AsyncSession,
    *,
    cred_row: IntegrationCredential | None,
    settings: dict[str, Any] | None = None,
    environment: str = "sandbox",
) -> dict[str, Any]:
    """Return usable DocuSign credentials, auto-refreshing JWT tokens when expired.

    Stores the refreshed access_token and token_expires_at encrypted back into
    `IntegrationCredential.encrypted_payload`.
    """
    from app.modules.integrations.router import decrypt_credential_payload

    creds: dict[str, Any] = dict(settings or {})
    if not cred_row:
        return creds

    payload = decrypt_credential_payload(cred_row)
    has_jwt = bool(
        payload.get("integration_key") and payload.get("user_id") and payload.get("private_key")
    )
    if has_jwt and _needs_refresh(payload):
        env = str((cred_row.config_metadata or {}).get("environment") or environment or "sandbox")
        token, expires_in = await mint_docusign_jwt_token(
            integration_key=str(payload["integration_key"]),
            user_id=str(payload["user_id"]),
            private_key_pem=str(payload["private_key"]),
            environment=env,
        )
        expires_at = datetime.now(UTC) + timedelta(seconds=expires_in)
        payload["access_token"] = token
        payload["token_expires_at"] = expires_at.isoformat()
        cred_row.encrypted_payload = encrypt_aes_gcm(
            json.dumps(payload),
            aad=f"{cred_row.organization_id}:{cred_row.id}",
        )
        cred_row.secret_hint = f"JWT ···{token[-4:]}" if len(token) >= 4 else "JWT active"
        cred_row.last_tested_at = datetime.now(UTC)
        cred_row.last_error = None
        await db.flush()

    creds.update(payload)
    return creds
