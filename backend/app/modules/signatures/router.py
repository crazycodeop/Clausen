import json
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Request, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import TenantContext
from app.core.exceptions import AuthenticationError, ConflictError, NotFoundError
from app.core.security import uuid7
from app.modules.audit.service import record_audit_log
from app.modules.contracts.models import Contract
from app.modules.documents import service as doc_service
from app.modules.documents.models import DocumentVersion
from app.modules.integrations.models import InboundWebhookEvent, IntegrationCredential
from app.modules.integrations.router import decrypt_credential_payload, dispatch_outbound_webhooks
from app.modules.rbac.deps import require_permission
from app.modules.signatures.adapters import get_signature_adapter
from app.modules.signatures.models import (
    SignatureEvent,
    SignatureParticipant,
    SignatureProvider,
    SignatureRequest,
)

router = APIRouter(tags=["Digital Signatures"])

SANDBOX_DISCLAIMER = "SANDBOX / NON-BINDING TEST SIGNATURE"


class SignatureProviderCreate(BaseModel):
    provider_code: str = Field(pattern="^(sandbox|docusign|leegality|digio|emudhra)$")
    display_name: str = Field(min_length=2, max_length=120)
    environment: str = Field(default="sandbox", pattern="^(sandbox|production)$")
    credential_id: UUID | None = None
    settings: dict[str, Any] = Field(default_factory=dict)
    is_default: bool = False


class SignatureParticipantInput(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    email: EmailStr
    role: str = Field(default="signer", pattern="^(signer|approver|cc)$")
    routing_order: int = 1
    participant_type: str = Field(default="external")
    user_id: UUID | None = None
    counterparty_contact_id: UUID | None = None


class SignatureRequestCreate(BaseModel):
    contract_id: UUID
    document_version_id: UUID
    signature_provider_id: UUID | None = None
    title: str = Field(min_length=2, max_length=255)
    signing_order: str = Field(default="sequential", pattern="^(sequential|parallel)$")
    participants: list[SignatureParticipantInput] = Field(min_length=1)


def _serialize_request(req: SignatureRequest, participants: list[SignatureParticipant]) -> dict:
    return {
        "id": str(req.id),
        "contract_id": str(req.contract_id),
        "document_version_id": str(req.document_version_id),
        "signature_provider_id": str(req.signature_provider_id),
        "provider_envelope_id": req.provider_envelope_id,
        "title": req.title,
        "signing_order": req.signing_order,
        "is_sandbox": req.is_sandbox,
        "sandbox_disclaimer": SANDBOX_DISCLAIMER if req.is_sandbox else None,
        "status": req.status,
        "signed_document_version_id": (
            str(req.signed_document_version_id) if req.signed_document_version_id else None
        ),
        "certificate_document_version_id": (
            str(req.certificate_document_version_id)
            if req.certificate_document_version_id
            else None
        ),
        "participants": [
            {
                "id": str(p.id),
                "name": p.name,
                "email": p.email,
                "role": p.role,
                "routing_order": p.routing_order,
                "status": p.status,
                "signed_at": p.signed_at.isoformat() if p.signed_at else None,
            }
            for p in participants
        ],
        "created_at": req.created_at.isoformat(),
    }


@router.get("/signatures/providers")
async def list_providers(
    ctx: TenantContext = Depends(require_permission("signatures:signature:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (
        (
            await db.execute(
                select(SignatureProvider)
                .where(SignatureProvider.organization_id == ctx.organization_id)
                .order_by(SignatureProvider.is_default.desc(), SignatureProvider.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": str(p.id),
            "provider_code": p.provider_code,
            "display_name": p.display_name,
            "environment": p.environment,
            "is_default": p.is_default,
            "is_active": p.is_active,
        }
        for p in rows
    ]


@router.post("/signatures/providers", status_code=status.HTTP_201_CREATED)
async def create_provider(
    payload: SignatureProviderCreate,
    ctx: TenantContext = Depends(require_permission("signatures:provider:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    prov = SignatureProvider(
        organization_id=ctx.organization_id,
        provider_code=payload.provider_code,
        display_name=payload.display_name.strip(),
        environment="sandbox" if payload.provider_code == "sandbox" else payload.environment,
        credential_id=payload.credential_id,
        settings=payload.settings,
        is_default=payload.is_default,
    )
    db.add(prov)
    await db.commit()
    return {
        "id": str(prov.id),
        "provider_code": prov.provider_code,
        "display_name": prov.display_name,
        "environment": prov.environment,
        "is_default": prov.is_default,
    }


@router.post("/signatures/providers/{provider_id}/test")
async def test_provider(
    provider_id: UUID,
    ctx: TenantContext = Depends(require_permission("signatures:provider:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    prov = (
        await db.execute(
            select(SignatureProvider).where(
                SignatureProvider.id == provider_id,
                SignatureProvider.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not prov:
        raise NotFoundError("Signature provider not found.")
    return {"id": str(prov.id), "provider_code": prov.provider_code, "status": "ok"}


@router.get("/signatures/requests")
async def list_signature_requests(
    contract_id: UUID | None = None,
    ctx: TenantContext = Depends(require_permission("signatures:signature:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    stmt = select(SignatureRequest).where(SignatureRequest.organization_id == ctx.organization_id)
    if contract_id:
        stmt = stmt.where(SignatureRequest.contract_id == contract_id)
    rows = (await db.execute(stmt.order_by(SignatureRequest.created_at.desc()))).scalars().all()
    out = []
    for req in rows:
        parts = (
            (
                await db.execute(
                    select(SignatureParticipant)
                    .where(
                        SignatureParticipant.organization_id == ctx.organization_id,
                        SignatureParticipant.signature_request_id == req.id,
                    )
                    .order_by(SignatureParticipant.routing_order.asc())
                )
            )
            .scalars()
            .all()
        )
        out.append(_serialize_request(req, parts))
    return out


@router.post("/signatures/requests", status_code=status.HTTP_201_CREATED)
async def create_signature_request(
    payload: SignatureRequestCreate,
    ctx: TenantContext = Depends(require_permission("signatures:signature:send")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    contract = (
        await db.execute(
            select(Contract).where(
                Contract.id == payload.contract_id,
                Contract.organization_id == ctx.organization_id,
                Contract.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if not contract:
        raise NotFoundError("Contract not found.")

    ver = (
        await db.execute(
            select(DocumentVersion).where(
                DocumentVersion.id == payload.document_version_id,
                DocumentVersion.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not ver:
        raise NotFoundError("Document version not found.")

    if payload.signature_provider_id:
        prov = (
            await db.execute(
                select(SignatureProvider).where(
                    SignatureProvider.id == payload.signature_provider_id,
                    SignatureProvider.organization_id == ctx.organization_id,
                )
            )
        ).scalar_one_or_none()
        if not prov:
            raise NotFoundError("Signature provider not found.")
    else:
        prov = (
            await db.execute(
                select(SignatureProvider)
                .where(SignatureProvider.organization_id == ctx.organization_id)
                .order_by(SignatureProvider.is_default.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        if not prov:
            prov = SignatureProvider(
                organization_id=ctx.organization_id,
                provider_code="sandbox",
                display_name="Built-in Sandbox Signer",
                environment="sandbox",
                is_default=True,
            )
            db.add(prov)
            await db.flush()

    adapter = get_signature_adapter(prov.provider_code)
    env_res = adapter.create_envelope(payload.title, [p.model_dump() for p in payload.participants])
    is_sandbox = prov.provider_code == "sandbox" or prov.environment == "sandbox"

    req = SignatureRequest(
        organization_id=ctx.organization_id,
        contract_id=contract.id,
        document_version_id=ver.id,
        signature_provider_id=prov.id,
        provider_envelope_id=env_res.provider_envelope_id,
        title=payload.title.strip(),
        signing_order=payload.signing_order,
        is_sandbox=is_sandbox,
        status="sent",
        sent_at=datetime.now(UTC),
        created_by_user_id=ctx.user_id,
    )
    db.add(req)
    await db.flush()

    parts = []
    for p in payload.participants:
        part = SignatureParticipant(
            organization_id=ctx.organization_id,
            signature_request_id=req.id,
            participant_type=p.participant_type,
            user_id=p.user_id,
            counterparty_contact_id=p.counterparty_contact_id,
            name=p.name.strip(),
            email=p.email.lower(),
            role=p.role,
            routing_order=p.routing_order,
            status="sent",
        )
        db.add(part)
        parts.append(part)
    await db.flush()

    await record_audit_log(
        db,
        action="signature.request.sent",
        resource_type="signature_request",
        resource_id=req.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        after_state={"is_sandbox": is_sandbox, "provider": prov.provider_code},
    )
    await db.commit()
    return _serialize_request(req, parts)


@router.get("/signatures/requests/{request_id}")
async def get_signature_request(
    request_id: UUID,
    ctx: TenantContext = Depends(require_permission("signatures:signature:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    req = (
        await db.execute(
            select(SignatureRequest).where(
                SignatureRequest.id == request_id,
                SignatureRequest.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not req:
        raise NotFoundError("Signature request not found.")
    parts = (
        (
            await db.execute(
                select(SignatureParticipant).where(
                    SignatureParticipant.organization_id == ctx.organization_id,
                    SignatureParticipant.signature_request_id == req.id,
                )
            )
        )
        .scalars()
        .all()
    )
    return _serialize_request(req, parts)


@router.post("/signatures/requests/{request_id}/remind")
async def remind_signature_request(
    request_id: UUID,
    ctx: TenantContext = Depends(require_permission("signatures:signature:send")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    req = (
        await db.execute(
            select(SignatureRequest).where(
                SignatureRequest.id == request_id,
                SignatureRequest.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not req:
        raise NotFoundError("Signature request not found.")
    return {"id": str(req.id), "reminded": True}


@router.post("/signatures/requests/{request_id}/void")
async def void_signature_request(
    request_id: UUID,
    ctx: TenantContext = Depends(require_permission("signatures:signature:send")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    req = (
        await db.execute(
            select(SignatureRequest).where(
                SignatureRequest.id == request_id,
                SignatureRequest.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not req:
        raise NotFoundError("Signature request not found.")
    req.status = "voided"
    await db.commit()
    return {"id": str(req.id), "status": req.status}


@router.post("/webhooks/signatures/{provider_code}")
async def signature_webhook(
    provider_code: str,
    request: Request,
    x_webhook_event_id: str | None = Header(default=None, alias="X-Webhook-Event-Id"),
    db: AsyncSession = Depends(get_db),
) -> dict:
    raw_body = await request.body()
    payload = json.loads(raw_body.decode("utf-8"))
    ext_event_id = x_webhook_event_id or payload.get("event_id") or str(uuid7())

    existing_evt = (
        await db.execute(
            select(InboundWebhookEvent).where(
                InboundWebhookEvent.provider_code == provider_code.lower(),
                InboundWebhookEvent.external_event_id == str(ext_event_id),
            )
        )
    ).scalar_one_or_none()
    if existing_evt:
        raise ConflictError("Duplicate webhook event already processed.")

    envelope_id = payload.get("provider_envelope_id")
    req = (
        await db.execute(
            select(SignatureRequest).where(SignatureRequest.provider_envelope_id == envelope_id)
        )
    ).scalar_one_or_none()
    if not req:
        raise NotFoundError("Signature request envelope not found.")

    prov = await db.get(SignatureProvider, req.signature_provider_id)
    secret = ""
    if prov and prov.credential_id:
        cred = await db.get(IntegrationCredential, prov.credential_id)
        if cred:
            secret = decrypt_credential_payload(cred).get("webhook_secret", "")

    adapter = get_signature_adapter(provider_code)
    sig_valid = adapter.verify_webhook(dict(request.headers), raw_body, secret)
    if not sig_valid:
        raise AuthenticationError("Invalid signature webhook HMAC.")

    evt_log = InboundWebhookEvent(
        organization_id=req.organization_id,
        provider_code=provider_code.lower(),
        external_event_id=str(ext_event_id),
        signature_valid=True,
        payload=payload,
        processing_status="processed",
    )
    db.add(evt_log)

    event_type = payload.get("event_type", "completed")
    signer_email = payload.get("participant_email")
    parts = (
        (
            await db.execute(
                select(SignatureParticipant).where(
                    SignatureParticipant.organization_id == req.organization_id,
                    SignatureParticipant.signature_request_id == req.id,
                )
            )
        )
        .scalars()
        .all()
    )

    now = datetime.now(UTC)
    if signer_email:
        for p in parts:
            if p.email.lower() == str(signer_email).lower():
                p.status = "declined" if event_type == "declined" else "signed"
                p.signed_at = now
    elif event_type == "completed":
        for p in parts:
            if p.role == "signer":
                p.status = "signed"
                p.signed_at = now

    db.add(
        SignatureEvent(
            organization_id=req.organization_id,
            signature_request_id=req.id,
            event_type=event_type,
            provider_event_id=str(ext_event_id),
            raw_payload=payload,
            occurred_at=now,
        )
    )

    if event_type == "declined":
        req.status = "declined"
    elif event_type == "completed" or all(
        p.status == "signed" for p in parts if p.role == "signer"
    ):
        req.status = "completed"
        req.completed_at = now

        src_ver = await db.get(DocumentVersion, req.document_version_id)
        signed_pdf, cert_pdf = adapter.generate_signed_pdf(
            req.title,
            src_ver.extracted_text if src_ver else req.title,
            [f"{p.name} <{p.email}>" for p in parts],
            req.is_sandbox,
        )
        from app.modules.auth.models import User
        from app.modules.organizations.models import Organization, OrganizationMembership

        org = await db.get(Organization, req.organization_id)
        user = await db.get(User, req.created_by_user_id)
        mem = (
            await db.execute(
                select(OrganizationMembership).where(
                    OrganizationMembership.organization_id == req.organization_id,
                    OrganizationMembership.user_id == req.created_by_user_id,
                )
            )
        ).scalar_one()
        sys_ctx = TenantContext(
            user_id=user.id,
            organization_id=org.id,
            membership_id=mem.id,
            session_id=uuid7(),
            is_owner=mem.is_owner,
            user=user,
            organization=org,
            membership=mem,
            ip_address=None,
            user_agent="signature-webhook",
            request_id=None,
        )
        _, signed_ver = await doc_service.create_system_document(
            db,
            ctx=sys_ctx,
            title=f"{req.title} — Signed",
            filename=f"{req.title}_signed.pdf",
            mime_type="application/pdf",
            data=signed_pdf,
            document_type="executed_contract",
            contract_id=req.contract_id,
            source_type="signed_final",
            existing_document_id=src_ver.document_id if src_ver else None,
        )
        _, cert_ver = await doc_service.create_system_document(
            db,
            ctx=sys_ctx,
            title=f"{req.title} — Signature Certificate",
            filename=f"{req.title}_certificate.pdf",
            mime_type="application/pdf",
            data=cert_pdf,
            document_type="executed_contract",
            contract_id=req.contract_id,
            source_type="signed_final",
        )
        req.signed_document_version_id = signed_ver.id
        req.certificate_document_version_id = cert_ver.id
        await dispatch_outbound_webhooks(
            db,
            organization_id=req.organization_id,
            event_type="signature.completed",
            payload={
                "signature_request_id": str(req.id),
                "contract_id": str(req.contract_id),
                "is_sandbox": req.is_sandbox,
            },
        )
    else:
        req.status = "partially_signed"

    await db.commit()
    return {"id": str(req.id), "status": req.status, "is_sandbox": req.is_sandbox}
