import hashlib
import hmac
import json
import time
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import TenantContext
from app.core.exceptions import NotFoundError
from app.core.security import decrypt_aes_gcm, encrypt_aes_gcm, generate_random_token, uuid7
from app.modules.audit.service import record_audit_log
from app.modules.integrations.models import (
    IntegrationCredential,
    IntegrationLog,
    WebhookDelivery,
    WebhookEndpoint,
)
from app.modules.rbac.deps import require_permission

router = APIRouter(tags=["Integrations & Outbound Webhooks"])


class CredentialCreateRequest(BaseModel):
    category: str = Field(pattern="^(ai|signature|email|storage|oauth|webhook_signing)$")
    provider_code: str = Field(min_length=2, max_length=64)
    label: str = Field(min_length=2, max_length=120)
    secret_payload: dict[str, Any]
    config_metadata: dict[str, Any] = Field(default_factory=dict)


class CredentialRotateRequest(BaseModel):
    secret_payload: dict[str, Any]
    config_metadata: dict[str, Any] | None = None


class WebhookEndpointCreateRequest(BaseModel):
    url: str = Field(min_length=8, max_length=500)
    description: str | None = None
    subscribed_events: list[str] = Field(default_factory=lambda: ["*"])


class WebhookEndpointUpdateRequest(BaseModel):
    url: str | None = None
    description: str | None = None
    subscribed_events: list[str] | None = None
    is_active: bool | None = None


def _mask_secret_hint(secret_payload: dict[str, Any]) -> str:
    for key in ("api_key", "secret", "access_token", "client_secret", "token"):
        val = secret_payload.get(key)
        if isinstance(val, str) and len(val) >= 6:
            return f"{val[:4]}...{val[-4:]}"
    return "configured"


def _serialize_credential(c: IntegrationCredential) -> dict:
    return {
        "id": str(c.id),
        "category": c.category,
        "provider_code": c.provider_code,
        "label": c.label,
        "has_secret": True,
        "secret_hint": c.secret_hint,
        "config_metadata": c.config_metadata or {},
        "status": c.status,
        "last_tested_at": c.last_tested_at.isoformat() if c.last_tested_at else None,
        "last_error": c.last_error,
        "created_at": c.created_at.isoformat(),
    }


def decrypt_credential_payload(cred: IntegrationCredential) -> dict[str, Any]:
    """Decrypt tenant credential payload with AAD binding organization_id:credential_id."""
    raw = decrypt_aes_gcm(
        cred.encrypted_payload,
        aad=f"{cred.organization_id}:{cred.id}",
    )
    return json.loads(raw)


async def dispatch_outbound_webhooks(
    db: AsyncSession,
    *,
    organization_id: UUID,
    event_type: str,
    payload: dict[str, Any],
) -> int:
    """Sign and dispatch event to matching active webhook endpoints."""
    endpoints = (
        (
            await db.execute(
                select(WebhookEndpoint).where(
                    WebhookEndpoint.organization_id == organization_id,
                    WebhookEndpoint.is_active.is_(True),
                )
            )
        )
        .scalars()
        .all()
    )

    sent = 0
    for ep in endpoints:
        subs = ep.subscribed_events or []
        if "*" not in subs and event_type not in subs:
            continue
        secret = decrypt_aes_gcm(ep.encrypted_signing_secret, aad=f"{organization_id}:{ep.id}")
        body_bytes = json.dumps({"event_type": event_type, "data": payload}).encode("utf-8")
        ts = str(int(time.time()))
        sig = hmac.new(
            secret.encode("utf-8"),
            f"{ts}.".encode() + body_bytes,
            hashlib.sha256,
        ).hexdigest()

        status_code: int | None = None
        delivery_status = "failed"
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.post(
                    ep.url,
                    content=body_bytes,
                    headers={
                        "Content-Type": "application/json",
                        "X-CLM-Signature": f"t={ts},v1={sig}",
                        "X-CLM-Event": event_type,
                    },
                )
                status_code = resp.status_code
                if 200 <= resp.status_code < 300:
                    delivery_status = "delivered"
        except Exception:
            delivery_status = "failed"

        db.add(
            WebhookDelivery(
                organization_id=organization_id,
                webhook_endpoint_id=ep.id,
                event_type=event_type,
                payload=payload,
                response_status=status_code,
                status=delivery_status,
                delivered_at=datetime.now(UTC) if delivery_status == "delivered" else None,
            )
        )
        sent += 1
    await db.flush()
    return sent


@router.get("/integrations")
async def list_integrations(
    ctx: TenantContext = Depends(require_permission("integrations:integration:manage")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (
        (
            await db.execute(
                select(IntegrationCredential)
                .where(IntegrationCredential.organization_id == ctx.organization_id)
                .order_by(IntegrationCredential.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    return [_serialize_credential(c) for c in rows]


@router.post("/integrations", status_code=status.HTTP_201_CREATED)
async def create_integration(
    payload: CredentialCreateRequest,
    ctx: TenantContext = Depends(require_permission("integrations:integration:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    cred_id = uuid7()
    encrypted = encrypt_aes_gcm(
        json.dumps(payload.secret_payload),
        aad=f"{ctx.organization_id}:{cred_id}",
    )
    cred = IntegrationCredential(
        id=cred_id,
        organization_id=ctx.organization_id,
        category=payload.category,
        provider_code=payload.provider_code.lower(),
        label=payload.label.strip(),
        encrypted_payload=encrypted,
        secret_hint=_mask_secret_hint(payload.secret_payload),
        config_metadata=payload.config_metadata,
        created_by_user_id=ctx.user_id,
    )
    db.add(cred)
    await db.flush()
    await record_audit_log(
        db,
        action="integration.credential.created",
        resource_type="integration_credential",
        resource_id=cred.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        after_state={"provider_code": cred.provider_code, "category": cred.category},
    )
    await db.commit()
    return _serialize_credential(cred)


class DocuSignJwtConnectRequest(BaseModel):
    account_id: str = Field(min_length=1, max_length=128)
    integration_key: str = Field(min_length=1, max_length=128)
    user_id: str = Field(min_length=1, max_length=128)
    private_key: str = Field(min_length=20)
    base_url: str = Field(default="https://demo.docusign.net/restapi", max_length=300)
    environment: str = Field(default="sandbox", pattern="^(sandbox|production)$")
    is_default: bool = True


@router.post("/integrations/docusign/connect-jwt")
async def connect_docusign_jwt(
    payload: DocuSignJwtConnectRequest,
    ctx: TenantContext = Depends(require_permission("integrations:integration:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Validate DocuSign JWT Grant, mint first access token, and upsert credential + provider."""
    from app.modules.signatures.docusign_auth import mint_docusign_jwt_token
    from app.modules.signatures.models import SignatureProvider

    normalized_base = payload.base_url.strip().rstrip("/") or "https://demo.docusign.net/restapi"
    if not normalized_base.endswith("/restapi"):
        normalized_base = f"{normalized_base}/restapi"

    access_token, expires_in = await mint_docusign_jwt_token(
        integration_key=payload.integration_key.strip(),
        user_id=payload.user_id.strip(),
        private_key_pem=payload.private_key,
        environment=payload.environment,
    )
    expires_at = datetime.now(UTC) + timedelta(seconds=expires_in)

    secret_payload = {
        "auth_mode": "jwt",
        "account_id": payload.account_id.strip(),
        "integration_key": payload.integration_key.strip(),
        "user_id": payload.user_id.strip(),
        "private_key": payload.private_key.strip().replace("\\n", "\n"),
        "base_url": normalized_base,
        "access_token": access_token,
        "token_expires_at": expires_at.isoformat(),
    }
    config_metadata = {
        "auth_mode": "jwt",
        "account_id": payload.account_id.strip(),
        "integration_key": payload.integration_key.strip(),
        "user_id": payload.user_id.strip(),
        "base_url": normalized_base,
        "environment": payload.environment,
        "token_expires_at": expires_at.isoformat(),
    }

    # Upsert existing DocuSign credential instead of creating duplicates
    existing_creds = (
        (
            await db.execute(
                select(IntegrationCredential)
                .where(
                    IntegrationCredential.organization_id == ctx.organization_id,
                    IntegrationCredential.provider_code == "docusign",
                )
                .order_by(IntegrationCredential.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    if existing_creds:
        cred = existing_creds[0]
        cred.encrypted_payload = encrypt_aes_gcm(
            json.dumps(secret_payload),
            aad=f"{ctx.organization_id}:{cred.id}",
        )
        cred.secret_hint = f"JWT ···{access_token[-4:]}"
        cred.config_metadata = config_metadata
        cred.last_tested_at = datetime.now(UTC)
        cred.last_error = None
        cred.status = "connected"
        stale_cred_ids = [c.id for c in existing_creds[1:]]
    else:
        cred_id = uuid7()
        cred = IntegrationCredential(
            id=cred_id,
            organization_id=ctx.organization_id,
            category="signature",
            provider_code="docusign",
            label="DocuSign Developer Sandbox"
            if payload.environment == "sandbox"
            else "DocuSign Production",
            encrypted_payload=encrypt_aes_gcm(
                json.dumps(secret_payload),
                aad=f"{ctx.organization_id}:{cred_id}",
            ),
            secret_hint=f"JWT ···{access_token[-4:]}",
            config_metadata=config_metadata,
            created_by_user_id=ctx.user_id,
            last_tested_at=datetime.now(UTC),
            status="connected",
        )
        db.add(cred)
        stale_cred_ids = []
    await db.flush()

    # Upsert DocuSign SignatureProvider and enforce single default
    all_provs = (
        (
            await db.execute(
                select(SignatureProvider).where(
                    SignatureProvider.organization_id == ctx.organization_id
                )
            )
        )
        .scalars()
        .all()
    )
    if payload.is_default:
        for p in all_provs:
            p.is_default = False

    ds_provs = [p for p in all_provs if p.provider_code == "docusign"]
    if ds_provs:
        prov = ds_provs[0]
        prov.credential_id = cred.id
        prov.environment = payload.environment
        prov.settings = {
            "base_url": normalized_base,
            "account_id": payload.account_id.strip(),
            "auth_mode": "jwt",
        }
        prov.is_default = payload.is_default
        for extra in ds_provs[1:]:
            await db.delete(extra)
    else:
        prov = SignatureProvider(
            organization_id=ctx.organization_id,
            provider_code="docusign",
            display_name="DocuSign Developer Sandbox"
            if payload.environment == "sandbox"
            else "DocuSign Production",
            environment=payload.environment,
            credential_id=cred.id,
            settings={
                "base_url": normalized_base,
                "account_id": payload.account_id.strip(),
                "auth_mode": "jwt",
            },
            is_default=payload.is_default,
        )
        db.add(prov)

    for scid in stale_cred_ids:
        sc = await db.get(IntegrationCredential, scid)
        if sc:
            await db.delete(sc)

    await record_audit_log(
        db,
        action="integration.docusign.jwt_connected",
        resource_type="integration_credential",
        resource_id=cred.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        after_state={
            "auth_mode": "jwt",
            "environment": payload.environment,
            "expires_at": expires_at.isoformat(),
        },
    )
    await db.commit()
    return {
        "credential_id": str(cred.id),
        "provider_id": str(prov.id),
        "auth_mode": "jwt",
        "token_expires_at": expires_at.isoformat(),
        "is_default": prov.is_default,
    }


@router.post("/integrations/{credential_id}/test")
async def test_integration(
    credential_id: UUID,
    ctx: TenantContext = Depends(require_permission("integrations:integration:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    cred = (
        await db.execute(
            select(IntegrationCredential).where(
                IntegrationCredential.id == credential_id,
                IntegrationCredential.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not cred:
        raise NotFoundError("Integration credential not found.")

    start = time.perf_counter()
    decrypted = decrypt_credential_payload(cred)
    ok = bool(decrypted)
    err_msg: str | None = None
    http_status: int | None = 200

    base_url = (cred.config_metadata or {}).get("base_url")
    if cred.provider_code == "groq" and decrypted.get("api_key"):
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.get(
                    "https://api.groq.com/openai/v1/models",
                    headers={"Authorization": f"Bearer {decrypted['api_key']}"},
                )
                http_status = resp.status_code
                ok = resp.status_code == 200
                if not ok:
                    err_msg = f"HTTP {resp.status_code}"
        except Exception as exc:
            ok = False
            http_status = None
            err_msg = str(exc)
    elif base_url and decrypted.get("api_key"):
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.get(
                    f"{base_url.rstrip('/')}/models",
                    headers={"Authorization": f"Bearer {decrypted['api_key']}"},
                )
                http_status = resp.status_code
                ok = resp.status_code < 400
        except Exception as exc:
            ok = False
            http_status = None
            err_msg = str(exc)

    latency = int((time.perf_counter() - start) * 1000)
    cred.last_tested_at = datetime.now(UTC)
    cred.status = "connected" if ok else "error"
    cred.last_error = err_msg

    log = IntegrationLog(
        organization_id=ctx.organization_id,
        credential_id=cred.id,
        provider_code=cred.provider_code,
        operation="test_connection",
        status="success" if ok else "failed",
        http_status=http_status,
        latency_ms=latency,
        error_summary=err_msg,
    )
    db.add(log)
    await db.commit()
    return {
        "credential_id": str(cred.id),
        "status": log.status,
        "http_status": http_status,
        "latency_ms": latency,
        "error_summary": err_msg,
    }


@router.post("/integrations/{credential_id}/rotate")
async def rotate_integration(
    credential_id: UUID,
    payload: CredentialRotateRequest,
    ctx: TenantContext = Depends(require_permission("integrations:integration:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    cred = (
        await db.execute(
            select(IntegrationCredential).where(
                IntegrationCredential.id == credential_id,
                IntegrationCredential.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not cred:
        raise NotFoundError("Integration credential not found.")
    cred.encrypted_payload = encrypt_aes_gcm(
        json.dumps(payload.secret_payload),
        aad=f"{ctx.organization_id}:{cred.id}",
    )
    cred.secret_hint = _mask_secret_hint(payload.secret_payload)
    if payload.config_metadata is not None:
        cred.config_metadata = payload.config_metadata
    cred.status = "connected"
    await db.commit()
    return _serialize_credential(cred)


@router.delete("/integrations/{credential_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_integration(
    credential_id: UUID,
    ctx: TenantContext = Depends(require_permission("integrations:integration:manage")),
    db: AsyncSession = Depends(get_db),
) -> None:
    cred = (
        await db.execute(
            select(IntegrationCredential).where(
                IntegrationCredential.id == credential_id,
                IntegrationCredential.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not cred:
        raise NotFoundError("Integration credential not found.")
    cred.status = "revoked"
    await db.commit()


@router.get("/integrations/{credential_id}/logs")
async def list_integration_logs(
    credential_id: UUID,
    ctx: TenantContext = Depends(require_permission("integrations:integration:manage")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (
        (
            await db.execute(
                select(IntegrationLog)
                .where(
                    IntegrationLog.organization_id == ctx.organization_id,
                    IntegrationLog.credential_id == credential_id,
                )
                .order_by(IntegrationLog.created_at.desc())
                .limit(50)
            )
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": str(r.id),
            "operation": r.operation,
            "status": r.status,
            "http_status": r.http_status,
            "latency_ms": r.latency_ms,
            "error_summary": r.error_summary,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.get("/webhooks")
async def list_webhooks(
    ctx: TenantContext = Depends(require_permission("integrations:integration:manage")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (
        (
            await db.execute(
                select(WebhookEndpoint)
                .where(WebhookEndpoint.organization_id == ctx.organization_id)
                .order_by(WebhookEndpoint.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": str(w.id),
            "url": w.url,
            "description": w.description,
            "subscribed_events": w.subscribed_events,
            "is_active": w.is_active,
            "created_at": w.created_at.isoformat(),
        }
        for w in rows
    ]


@router.post("/webhooks", status_code=status.HTTP_201_CREATED)
async def create_webhook(
    payload: WebhookEndpointCreateRequest,
    ctx: TenantContext = Depends(require_permission("integrations:integration:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    ep_id = uuid7()
    signing_secret = f"whsec_{generate_random_token(24)}"
    ep = WebhookEndpoint(
        id=ep_id,
        organization_id=ctx.organization_id,
        url=payload.url.strip(),
        description=payload.description,
        subscribed_events=payload.subscribed_events,
        encrypted_signing_secret=encrypt_aes_gcm(
            signing_secret, aad=f"{ctx.organization_id}:{ep_id}"
        ),
    )
    db.add(ep)
    await db.commit()
    return {
        "id": str(ep.id),
        "url": ep.url,
        "subscribed_events": ep.subscribed_events,
        "signing_secret": signing_secret,
        "is_active": ep.is_active,
    }


@router.patch("/webhooks/{webhook_id}")
async def update_webhook(
    webhook_id: UUID,
    payload: WebhookEndpointUpdateRequest,
    ctx: TenantContext = Depends(require_permission("integrations:integration:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    ep = (
        await db.execute(
            select(WebhookEndpoint).where(
                WebhookEndpoint.id == webhook_id,
                WebhookEndpoint.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not ep:
        raise NotFoundError("Webhook endpoint not found.")
    if payload.url is not None:
        ep.url = payload.url.strip()
    if payload.description is not None:
        ep.description = payload.description
    if payload.subscribed_events is not None:
        ep.subscribed_events = payload.subscribed_events
    if payload.is_active is not None:
        ep.is_active = payload.is_active
    await db.commit()
    return {"id": str(ep.id), "url": ep.url, "is_active": ep.is_active}


@router.delete("/webhooks/{webhook_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_webhook(
    webhook_id: UUID,
    ctx: TenantContext = Depends(require_permission("integrations:integration:manage")),
    db: AsyncSession = Depends(get_db),
) -> None:
    ep = (
        await db.execute(
            select(WebhookEndpoint).where(
                WebhookEndpoint.id == webhook_id,
                WebhookEndpoint.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not ep:
        raise NotFoundError("Webhook endpoint not found.")
    await db.delete(ep)
    await db.commit()


@router.get("/webhooks/{webhook_id}/deliveries")
async def list_webhook_deliveries(
    webhook_id: UUID,
    ctx: TenantContext = Depends(require_permission("integrations:integration:manage")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (
        (
            await db.execute(
                select(WebhookDelivery)
                .where(
                    WebhookDelivery.organization_id == ctx.organization_id,
                    WebhookDelivery.webhook_endpoint_id == webhook_id,
                )
                .order_by(WebhookDelivery.created_at.desc())
                .limit(50)
            )
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": str(d.id),
            "event_type": d.event_type,
            "response_status": d.response_status,
            "status": d.status,
            "created_at": d.created_at.isoformat(),
        }
        for d in rows
    ]
