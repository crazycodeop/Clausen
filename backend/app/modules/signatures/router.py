import html
import json
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Request, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.deps import TenantContext
from app.core.exceptions import AppError, AuthenticationError, ConflictError, NotFoundError
from app.core.security import sha256_hex, uuid7
from app.modules.audit.service import record_audit_log
from app.modules.contracts.models import Contract
from app.modules.documents import service as doc_service
from app.modules.documents.models import DocumentVersion
from app.modules.integrations.models import InboundWebhookEvent, IntegrationCredential
from app.modules.integrations.router import decrypt_credential_payload, dispatch_outbound_webhooks
from app.modules.notifications.email import enqueue_and_send_email
from app.modules.rbac.deps import require_permission
from app.modules.signatures.adapters import DocuSignSandboxAdapter, get_signature_adapter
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
    signing_placement_mode: str | None = Field(default=None, pattern="^(footer|custom)$")
    signature_fields: list[dict[str, Any]] | None = None
    override_approval_guard: bool = False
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
        "signing_placement_mode": req.signing_placement_mode or "footer",
        "signature_fields_snapshot": req.signature_fields_snapshot or [],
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
                "participant_type": p.participant_type,
                "role": p.role,
                "routing_order": p.routing_order,
                "status": p.status,
                "viewed_at": p.viewed_at.isoformat() if p.viewed_at else None,
                "signed_at": p.signed_at.isoformat() if p.signed_at else None,
                "decline_reason": p.decline_reason,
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
    if payload.is_default:
        existing_defaults = (
            (
                await db.execute(
                    select(SignatureProvider).where(
                        SignatureProvider.organization_id == ctx.organization_id,
                        SignatureProvider.is_default.is_(True),
                    )
                )
            )
            .scalars()
            .all()
        )
        for existing in existing_defaults:
            existing.is_default = False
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


@router.get("/signatures/my-assignments")
async def list_my_signature_assignments(
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    """Return signing assignments addressed to the current user (by user_id or email)."""
    from sqlalchemy import func, or_

    user_email = (ctx.user.email or "").lower()
    rows = (
        await db.execute(
            select(SignatureParticipant, SignatureRequest, Contract)
            .join(
                SignatureRequest,
                (SignatureRequest.id == SignatureParticipant.signature_request_id)
                & (SignatureRequest.organization_id == SignatureParticipant.organization_id),
            )
            .join(
                Contract,
                (Contract.id == SignatureRequest.contract_id)
                & (Contract.organization_id == SignatureRequest.organization_id),
            )
            .where(
                SignatureParticipant.organization_id == ctx.organization_id,
                SignatureRequest.status != "cancelled",
                or_(
                    SignatureParticipant.user_id == ctx.user_id,
                    func.lower(SignatureParticipant.email) == user_email,
                ),
            )
            .order_by(SignatureRequest.created_at.desc())
        )
    ).all()

    return [
        {
            "participant_id": str(part.id),
            "signature_request_id": str(req.id),
            "contract_id": str(contract.id),
            "contract_number": contract.contract_number,
            "contract_title": contract.title,
            "title": req.title,
            "participant_type": part.participant_type,
            "status": part.status,
            "envelope_status": req.status,
            "is_my_turn": part.status == "sent"
            and req.status in ("sent", "partially_signed", "pending"),
            "signed_at": part.signed_at.isoformat() if part.signed_at else None,
            "created_at": req.created_at.isoformat(),
        }
        for part, req, contract in rows
    ]


@router.post("/signatures/requests/{request_id}/my-signing-link")
async def create_my_signing_link(
    request_id: UUID,
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Generate a fresh secure signing portal URL for the currently authenticated signer."""
    from sqlalchemy import func, or_

    user_email = (ctx.user.email or "").lower()
    part = (
        await db.execute(
            select(SignatureParticipant).where(
                SignatureParticipant.organization_id == ctx.organization_id,
                SignatureParticipant.signature_request_id == request_id,
                or_(
                    SignatureParticipant.user_id == ctx.user_id,
                    func.lower(SignatureParticipant.email) == user_email,
                ),
            )
        )
    ).scalar_one_or_none()
    if not part:
        raise NotFoundError("No signing assignment found for your account.")
    if part.status == "signed":
        raise ConflictError("You have already signed this contract.")
    if part.status != "sent":
        raise ConflictError("It is not your turn to sign this contract yet.")

    raw_token = secrets.token_urlsafe(32)
    part.access_token_hash = sha256_hex(raw_token)
    part.access_expires_at = datetime.now(UTC) + timedelta(days=14)
    part.otp_required = True
    await db.commit()
    return {"signing_url": f"{settings.frontend_url.rstrip('/')}/sign/{raw_token}"}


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

    # Pre-execution compliance gate: block signing while approvals or deviations are unresolved
    from app.modules.contracts.models import ClauseDeviation
    from app.modules.workflows.models import ApprovalRequest

    all_approvals = (
        (
            await db.execute(
                select(ApprovalRequest)
                .where(
                    ApprovalRequest.organization_id == ctx.organization_id,
                    ApprovalRequest.contract_id == contract.id,
                )
                .order_by(ApprovalRequest.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    # Block only on currently pending rounds, or if the LATEST round is rejected/returned.
    # Older rejected/returned rounds superseded by a newer approved round must not block signing.
    pending_approvals = [a for a in all_approvals if a.status == "pending"]
    blocking_approvals = list(pending_approvals)
    if (
        not pending_approvals
        and all_approvals
        and all_approvals[0].status in ("rejected", "revision_requested")
    ):
        blocking_approvals = [all_approvals[0]]
    blocking_deviations = (
        (
            await db.execute(
                select(ClauseDeviation).where(
                    ClauseDeviation.organization_id == ctx.organization_id,
                    ClauseDeviation.contract_id == contract.id,
                    ClauseDeviation.status.in_(["pending_approval", "rejected"]),
                )
            )
        )
        .scalars()
        .all()
    )
    if (blocking_approvals or blocking_deviations) and not payload.override_approval_guard:
        parts_msg = []
        if blocking_approvals:
            parts_msg.append(f"{len(blocking_approvals)} unresolved approval request(s)")
        if blocking_deviations:
            parts_msg.append(f"{len(blocking_deviations)} unresolved clause deviation(s)")
        raise AppError(
            f"Signing blocked until {' and '.join(parts_msg)} are approved.",
            code="APPROVAL_REQUIRED",
            status_code=422,
        )
    if (blocking_approvals or blocking_deviations) and payload.override_approval_guard:
        await record_audit_log(
            db,
            action="signature.approval_guard.overridden",
            resource_type="contract",
            resource_id=contract.id,
            organization_id=ctx.organization_id,
            actor_user_id=ctx.user_id,
            ip_address=ctx.ip_address,
            metadata={
                "blocking_approvals": len(blocking_approvals),
                "blocking_deviations": len(blocking_deviations),
            },
        )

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

    placement_mode = payload.signing_placement_mode or contract.signing_placement_mode or "footer"
    fields_snapshot = (
        payload.signature_fields
        if payload.signature_fields is not None
        else (contract.signature_fields or [])
    )

    adapter = get_signature_adapter(prov.provider_code)
    if isinstance(adapter, DocuSignSandboxAdapter):
        from app.modules.signatures.docusign_auth import ensure_fresh_docusign_credentials

        cred_row = (
            await db.get(IntegrationCredential, prov.credential_id)
            if prov.credential_id
            else None
        )
        if cred_row and cred_row.organization_id != ctx.organization_id:
            cred_row = None
        creds = await ensure_fresh_docusign_credentials(
            db,
            cred_row=cred_row,
            settings=prov.settings or {},
            environment=prov.environment or "sandbox",
        )
        from app.modules.documents.stamp_builder import build_effective_contract_pdf

        doc_bytes, doc_name, _has_stamp = await build_effective_contract_pdf(
            db, organization_id=ctx.organization_id, contract=contract
        )
        env_res = await adapter.create_remote_envelope(
            title=payload.title,
            document_bytes=doc_bytes,
            document_name=doc_name,
            participants=[p.model_dump() for p in payload.participants],
            signature_fields=fields_snapshot,
            credentials=creds,
            embedded=True,
            signing_placement_mode=placement_mode,
        )
    else:
        env_res = adapter.create_envelope(
            payload.title, [p.model_dump() for p in payload.participants]
        )
    is_sandbox = prov.provider_code == "sandbox" or prov.environment == "sandbox"

    req = SignatureRequest(
        organization_id=ctx.organization_id,
        contract_id=contract.id,
        document_version_id=ver.id,
        signature_provider_id=prov.id,
        provider_envelope_id=env_res.provider_envelope_id,
        title=payload.title.strip(),
        signing_order=payload.signing_order,
        signing_placement_mode=placement_mode,
        signature_fields_snapshot=fields_snapshot,
        is_sandbox=is_sandbox,
        status="sent",
        sent_at=datetime.now(UTC),
        created_by_user_id=ctx.user_id,
    )
    db.add(req)
    await db.flush()

    parts = []
    signing_links: list[dict[str, str]] = []
    expiry = datetime.now(UTC) + timedelta(days=14)
    frontend_base = settings.frontend_url.rstrip("/")

    is_sequential = (req.signing_order or "sequential") == "sequential"
    signer_orders = [p.routing_order for p in payload.participants if p.role == "signer"]
    first_order = min(signer_orders) if signer_orders else 1

    for p in payload.participants:
        should_notify_now = (p.role == "signer") and (
            not is_sequential or p.routing_order == first_order
        )
        raw_token = secrets.token_urlsafe(32) if p.role == "signer" else None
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
            status="sent" if should_notify_now else "waiting",
            access_token_hash=sha256_hex(raw_token) if raw_token else None,
            access_expires_at=expiry if raw_token else None,
            otp_required=bool(raw_token),
        )
        db.add(part)
        parts.append(part)
        if raw_token and should_notify_now:
            link = f"{frontend_base}/sign/{raw_token}"
            signing_links.append(
                {
                    "name": part.name,
                    "email": part.email,
                    "party_role": "internal"
                    if part.participant_type == "internal"
                    else "counterparty",
                    "signing_url": link,
                }
            )
            value_str = (
                f"{contract.currency} {contract.contract_value:,.2f}"
                if contract.contract_value is not None
                else "Not specified"
            )
            eff_str = contract.effective_date.isoformat() if contract.effective_date else "TBD"
            exp_str = contract.expiry_date.isoformat() if contract.expiry_date else "TBD"
            from app.modules.notifications.templates import render_email_html

            role_label = (
                "Internal Signatory"
                if part.participant_type == "internal"
                else "Counterparty Signatory"
            )
            await enqueue_and_send_email(
                db,
                recipient_email=part.email,
                subject=f"Signature requested: {contract.contract_number} — {contract.title}",
                template_key="signature_invitation",
                html_body=render_email_html(
                    title="Your signature is requested",
                    eyebrow="E-Signature",
                    badge_label=role_label,
                    badge_tone="info",
                    greeting=f"Hello {part.name},",
                    intro=(
                        f"<strong>{html.escape(ctx.organization.name)}</strong> has invited you "
                        f"to review and electronically sign the agreement below."
                    ),
                    details=[
                        ("Contract Number", contract.contract_number),
                        ("Agreement Title", contract.title),
                        ("Contract Value", value_str),
                        ("Effective / Expiry", f"{eff_str} to {exp_str}"),
                        ("Signature Placement", placement_mode.title()),
                    ],
                    cta_label="Review & Sign Contract",
                    cta_url=link,
                    note=(
                        "This secure link expires in 14 days and only grants access to review "
                        "and sign this specific document. You will verify your identity with a "
                        "one-time code before signing."
                    ),
                ),
                text_body=(
                    f"Hello {part.name},\n\n"
                    f"{ctx.organization.name} invited you to review and sign "
                    f"{contract.contract_number} — {contract.title}.\n"
                    f"Value: {value_str}\nDates: {eff_str} to {exp_str}\n\n"
                    f"Open secure signing portal: {link}\n\n"
                    f"This link expires in 14 days."
                ),
                organization_id=ctx.organization_id,
                aggregate_type="signature_request",
                aggregate_id=req.id,
            )
            # Also create an in-app bell notification if this signer is an internal user
            from sqlalchemy import func as sa_func

            from app.modules.auth.models import User as AuthUser
            from app.modules.notifications.service import notify_user

            internal_user_id = part.user_id
            if not internal_user_id:
                matched_u = (
                    await db.execute(
                        select(AuthUser.id).where(
                            sa_func.lower(AuthUser.email) == part.email.lower()
                        )
                    )
                ).scalar_one_or_none()
                internal_user_id = matched_u
            if internal_user_id:
                await notify_user(
                    db,
                    organization_id=ctx.organization_id,
                    recipient_user_id=internal_user_id,
                    event_type="signature_requested",
                    title=f"Signature requested: {contract.contract_number}",
                    body=(
                        f"Please review and sign '{contract.title}'. "
                        f"Check your email link to complete signing."
                    ),
                    entity_type="contract",
                    entity_id=contract.id,
                    action_url=f"/contracts/{contract.id}",
                    send_email=False,
                )
    await db.flush()

    await record_audit_log(
        db,
        action="signature.request.sent",
        resource_type="signature_request",
        resource_id=req.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        after_state={
            "is_sandbox": is_sandbox,
            "provider": prov.provider_code,
            "placement_mode": placement_mode,
            "recipients": [p.email for p in parts],
        },
        metadata={"contract_id": str(contract.id), "contract_number": contract.contract_number},
    )
    await db.commit()
    result = _serialize_request(req, parts)
    result["signing_links"] = signing_links
    return result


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
    if req.status in ("completed", "declined", "cancelled"):
        raise AppError("Cannot remind a closed signature request.")

    pending_parts = (
        (
            await db.execute(
                select(SignatureParticipant).where(
                    SignatureParticipant.organization_id == ctx.organization_id,
                    SignatureParticipant.signature_request_id == req.id,
                    SignatureParticipant.role == "signer",
                    SignatureParticipant.status.in_(["pending", "sent", "viewed"]),
                )
            )
        )
        .scalars()
        .all()
    )
    reminded_emails = []
    for p in pending_parts:
        await enqueue_and_send_email(
            db,
            recipient_email=p.email,
            subject=f"Reminder to sign: {req.title}",
            template_key="signature_reminder",
            html_body=(
                f"<p>Hello {html.escape(p.name)},</p>"
                f"<p>This is a friendly reminder to review and sign "
                f"<strong>{html.escape(req.title)}</strong>.</p>"
                f"<p>Use the secure signing link sent in your original invitation email.</p>"
            ),
            text_body=(
                f"Hello {p.name},\n\nReminder to sign: {req.title}.\n"
                "Please use the secure link from your original signing email.\n"
            ),
            organization_id=ctx.organization_id,
            aggregate_type="signature_request",
            aggregate_id=req.id,
        )
        reminded_emails.append(p.email)

    await record_audit_log(
        db,
        action="signature.reminded",
        resource_type="signature_request",
        resource_id=req.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        ip_address=ctx.ip_address,
        after_state={"recipients": reminded_emails},
    )
    await db.commit()
    return {"id": str(req.id), "reminded": reminded_emails, "count": len(reminded_emails)}
