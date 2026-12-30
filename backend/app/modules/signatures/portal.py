"""Secure, token-scoped Counterparty & Signer Portal API.

External signers NEVER receive organization access, session cookies, or
permissions beyond viewing and signing the single contract document version
assigned to their emailed capability token.

Every view, sign, and decline action is recorded immutably in `audit_logs`
with exact timestamp, actor name/email, actor_type, IP address, and User-Agent.
"""

import asyncio
import html
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.exceptions import AppError, NotFoundError
from app.core.security import sha256_hex, uuid7
from app.modules.audit.service import record_audit_log
from app.modules.auth.models import User
from app.modules.contracts.models import Contract, ContractParty
from app.modules.counterparties.models import Counterparty
from app.modules.documents import service as doc_service
from app.modules.documents.models import DocumentVersion
from app.modules.notifications.email import enqueue_and_send_email
from app.modules.organizations.models import Organization
from app.modules.signatures.adapters import (
    DocuSignSandboxAdapter,
    render_executed_signature_packet_pdf,
)
from app.modules.signatures.models import (
    SignatureEvent,
    SignatureParticipant,
    SignatureProvider,
    SignatureRequest,
)

router = APIRouter(prefix="/public/sign", tags=["External Signing Portal"])

_MAX_SIG_IMAGE_LEN = 400_000  # ~300 KB base64 PNG safety cap


class SignCompletePayload(BaseModel):
    signature_type: str = Field(default="typed", pattern="^(draw|typed)$")
    typed_name: str = Field(default="", max_length=200)
    signature_image_data: str | None = None
    field_values: dict[str, str] = Field(default_factory=dict)
    consent_accepted: bool = False


class SignDeclinePayload(BaseModel):
    reason: str = Field(default="", max_length=1000)


class OtpVerifyPayload(BaseModel):
    code: str = Field(min_length=4, max_length=10)


def _client_info(request: Request) -> tuple[str | None, str | None]:
    fwd = request.headers.get("X-Forwarded-For")
    ip = fwd.split(",")[0].strip() if fwd else (request.client.host if request.client else None)
    return ip, request.headers.get("User-Agent")


async def _load_token_context(
    db: AsyncSession, raw_token: str
) -> tuple[SignatureParticipant, SignatureRequest, Contract, DocumentVersion]:
    token_hash = sha256_hex(raw_token.strip())
    part = (
        await db.execute(
            select(SignatureParticipant).where(SignatureParticipant.access_token_hash == token_hash)
        )
    ).scalar_one_or_none()
    if not part:
        raise NotFoundError("Invalid or unrecognized signing link.")

    now = datetime.now(UTC)
    if part.post_sign_expires_at:
        pexp = part.post_sign_expires_at
        if pexp.tzinfo is None:
            pexp = pexp.replace(tzinfo=UTC)
        if pexp <= now:
            raise AppError(
                "Your temporary post-signing session has expired for security.",
                code="SIGNING_SESSION_EXPIRED",
                status_code=410,
            )
    if part.access_expires_at:
        exp = part.access_expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=UTC)
        if exp <= now:
            raise AppError(
                "This signing link has expired. Ask the sender for a new link.",
                code="SIGNING_LINK_EXPIRED",
                status_code=410,
            )

    req = (
        await db.execute(
            select(SignatureRequest).where(
                SignatureRequest.id == part.signature_request_id,
                SignatureRequest.organization_id == part.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not req:
        raise NotFoundError("Signature request not found.")

    contract = (
        await db.execute(
            select(Contract).where(
                Contract.id == req.contract_id,
                Contract.organization_id == req.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not contract:
        raise NotFoundError("Contract not found.")

    ver = (
        await db.execute(
            select(DocumentVersion).where(
                DocumentVersion.id == req.document_version_id,
                DocumentVersion.organization_id == req.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not ver:
        raise NotFoundError("Contract document version not found.")

    return part, req, contract, ver


@router.get("/{token}")
async def get_signing_portal(
    token: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    part, req, contract, ver = await _load_token_context(db, token)
    ip, ua = _client_info(request)
    now = datetime.now(UTC)

    # Record first/subsequent view immutably
    first_view = part.viewed_at is None
    if first_view:
        part.viewed_at = now
    await record_audit_log(
        db,
        action="signature.link_opened",
        resource_type="signature_request",
        resource_id=req.id,
        organization_id=req.organization_id,
        actor_type="external_signer" if part.participant_type != "internal" else "user",
        actor_user_id=part.user_id,
        ip_address=ip,
        user_agent=ua,
        metadata={
            "signer_name": part.name,
            "signer_email": part.email,
            "party_role": "internal" if part.participant_type == "internal" else "counterparty",
            "contract_id": str(contract.id),
            "first_view": first_view,
        },
    )
    await db.commit()

    org = await db.get(Organization, req.organization_id)
    cp_name = (
        await db.execute(
            select(Counterparty.legal_name)
            .join(
                ContractParty,
                (ContractParty.counterparty_id == Counterparty.id)
                & (ContractParty.organization_id == Counterparty.organization_id),
            )
            .where(
                ContractParty.organization_id == req.organization_id,
                ContractParty.contract_id == contract.id,
            )
            .order_by(ContractParty.is_primary.desc())
            .limit(1)
        )
    ).scalar_one_or_none()

    all_parts = (
        (
            await db.execute(
                select(SignatureParticipant)
                .where(
                    SignatureParticipant.organization_id == req.organization_id,
                    SignatureParticipant.signature_request_id == req.id,
                )
                .order_by(SignatureParticipant.routing_order.asc())
            )
        )
        .scalars()
        .all()
    )

    my_party = "internal" if part.participant_type == "internal" else "counterparty"
    fields = req.signature_fields_snapshot or contract.signature_fields or []
    sanitized_fields = []
    for f in fields:
        sanitized_fields.append(
            {
                **f,
                "editable": f.get("party_role") == my_party
                and part.status not in ("signed", "declined")
                and req.status not in ("completed", "declined", "cancelled"),
            }
        )

    prov = await db.get(SignatureProvider, req.signature_provider_id)
    provider_code = prov.provider_code if prov else "sandbox"
    use_embedded_docusign = provider_code == "docusign" and bool(req.provider_envelope_id)

    doc_stem = Path(ver.original_filename or "agreement").stem or "agreement"
    doc_is_pdf_rendered = ver.rendered_pdf_status in ("ready", "native") or (
        ver.mime_type == "application/pdf"
    )
    doc_filename = f"{doc_stem}.pdf" if doc_is_pdf_rendered else ver.original_filename
    doc_mime = "application/pdf" if doc_is_pdf_rendered else ver.mime_type

    return {
        "envelope": {
            "id": str(req.id),
            "title": req.title,
            "status": req.status,
            "is_sandbox": req.is_sandbox,
            "provider_code": provider_code,
            "provider_envelope_id": req.provider_envelope_id,
            "use_embedded_docusign": use_embedded_docusign,
            "signing_order": req.signing_order,
            "signing_placement_mode": req.signing_placement_mode or "footer",
            "completed_at": req.completed_at.isoformat() if req.completed_at else None,
        },
        "contract": {
            "contract_number": contract.contract_number,
            "title": contract.title,
            "description": contract.description,
            "internal_party_name": org.name if org else "Internal Party",
            "counterparty_name": cp_name or "Counterparty",
            "contract_value": float(contract.contract_value)
            if contract.contract_value is not None
            else None,
            "currency": contract.currency,
            "effective_date": contract.effective_date.isoformat()
            if contract.effective_date
            else None,
            "expiry_date": contract.expiry_date.isoformat() if contract.expiry_date else None,
            "governing_law": contract.governing_law,
        },
        "document": {
            "filename": doc_filename,
            "mime_type": doc_mime,
            "version_number": ver.version_number,
            "page_count": ver.rendered_pdf_page_count or ver.page_count,
        },
        "participant": {
            "id": str(part.id),
            "name": part.name,
            "email": part.email,
            "party_role": my_party,
            "role": part.role,
            "status": part.status,
            "otp_required": bool(part.otp_required),
            "otp_verified": bool(part.otp_verified_at is not None),
            "signed_at": part.signed_at.isoformat() if part.signed_at else None,
            "post_sign_expires_at": part.post_sign_expires_at.isoformat()
            if part.post_sign_expires_at
            else None,
            "decline_reason": part.decline_reason,
        },
        "participants_status": [
            {
                "name": p.name,
                "party_role": "internal" if p.participant_type == "internal" else "counterparty",
                "status": p.status,
                "signed_at": p.signed_at.isoformat() if p.signed_at else None,
            }
            for p in all_parts
        ],
        "fields": sanitized_fields,
    }


@router.get("/{token}/document")
async def get_signing_document(
    token: str,
    db: AsyncSession = Depends(get_db),
) -> Response:
    from app.modules.documents.pdf_render import ensure_version_rendered_pdf

    part, req, _, ver = await _load_token_context(db, token)
    if part.otp_required and not part.otp_verified_at and part.status != "signed":
        raise AppError(
            "Verify the one-time code sent to your email before viewing this agreement.",
            code="OTP_VERIFICATION_REQUIRED",
            status_code=403,
        )
    # If an earlier signatory (e.g., internal party) has already signed, ALWAYS serve
    # the live DocuSign-signed PDF so the counterparty sees their signature!
    if req.signed_document_version_id:
        signed_ver = await db.get(DocumentVersion, req.signed_document_version_id)
        if signed_ver:
            raw_signed = await asyncio.to_thread(
                doc_service._read_s3_object,
                signed_ver.storage_bucket,
                signed_ver.storage_key,
            )
            if raw_signed.startswith(b"%PDF-"):
                return Response(
                    content=raw_signed,
                    media_type="application/pdf",
                    headers={
                        "Content-Disposition": (
                            f'inline; filename="{signed_ver.original_filename}"'
                        )
                    },
                )
    try:
        from app.modules.contracts.models import Contract
        from app.modules.documents.stamp_builder import build_effective_contract_pdf

        contract_row = await db.get(Contract, req.contract_id)
        if contract_row:
            eff_pdf, eff_name, _has_stamp = await build_effective_contract_pdf(
                db, organization_id=req.organization_id, contract=contract_row
            )
            await db.commit()
            return Response(
                content=eff_pdf,
                media_type="application/pdf",
                headers={"Content-Disposition": f'inline; filename="{eff_name}"'},
            )
    except Exception:
        pass
    try:
        canonical_pdf = await ensure_version_rendered_pdf(db, ver, force=False)
        if canonical_pdf is not None:
            await db.commit()
            stem = Path(ver.original_filename or "agreement").stem or "agreement"
            return Response(
                content=canonical_pdf,
                media_type="application/pdf",
                headers={"Content-Disposition": f'inline; filename="{stem}.pdf"'},
            )
    except Exception:
        pass
    raw = await asyncio.to_thread(doc_service._read_s3_object, ver.storage_bucket, ver.storage_key)
    return Response(
        content=raw,
        media_type=ver.mime_type,
        headers={"Content-Disposition": f'inline; filename="{ver.original_filename}"'},
    )


async def _load_docusign_creds(db: AsyncSession, req: SignatureRequest) -> dict[str, Any]:
    from app.modules.integrations.models import IntegrationCredential
    from app.modules.signatures.docusign_auth import ensure_fresh_docusign_credentials

    prov = await db.get(SignatureProvider, req.signature_provider_id)
    if not prov or prov.provider_code != "docusign":
        raise AppError(
            "This envelope is not configured for DocuSign.",
            code="NOT_DOCUSIGN",
            status_code=400,
        )
    cred_row = (
        await db.get(IntegrationCredential, prov.credential_id)
        if prov.credential_id
        else None
    )
    if cred_row and cred_row.organization_id != req.organization_id:
        cred_row = None
    return await ensure_fresh_docusign_credentials(
        db,
        cred_row=cred_row,
        settings=prov.settings or {},
        environment=prov.environment or "sandbox",
    )


class DocuSignLaunchPayload(BaseModel):
    signatory_name: str | None = Field(default=None, max_length=200)


@router.post("/{token}/docusign/launch")
async def launch_docusign_embedded(
    token: str,
    request: Request,
    payload: DocuSignLaunchPayload | None = None,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Create a live embedded DocuSign signing session URL after OTP verification."""
    part, req, contract, _ = await _load_token_context(db, token)
    if part.otp_required and not part.otp_verified_at:
        raise AppError(
            "Verify the one-time email code before launching DocuSign.",
            code="OTP_REQUIRED",
            status_code=403,
        )
    if part.status == "signed":
        raise AppError(
            "You have already signed this contract.",
            code="ALREADY_SIGNED",
            status_code=409,
        )
    if not req.provider_envelope_id:
        raise AppError("DocuSign envelope ID missing.", code="ENVELOPE_MISSING", status_code=422)

    desired_name = ((payload.signatory_name if payload else None) or "").strip()
    if desired_name and len(desired_name) < 2:
        raise AppError(
            "Authorized signatory name must be at least 2 characters.",
            code="INVALID_SIGNATORY_NAME",
            status_code=422,
        )

    all_parts = (
        (
            await db.execute(
                select(SignatureParticipant)
                .where(
                    SignatureParticipant.organization_id == req.organization_id,
                    SignatureParticipant.signature_request_id == req.id,
                )
                .order_by(SignatureParticipant.routing_order.asc())
            )
        )
        .scalars()
        .all()
    )
    idx = next((i for i, p in enumerate(all_parts, start=1) if p.id == part.id), 1)
    creds = await _load_docusign_creds(db, req)
    adapter = DocuSignSandboxAdapter()

    effective_name = desired_name or part.name
    if desired_name and desired_name != part.name:
        await adapter.update_recipient_name(
            envelope_id=req.provider_envelope_id,
            recipient_id=str(idx),
            recipient_email=part.email,
            recipient_name=effective_name,
            client_user_id=f"clausen-{idx}",
            credentials=creds,
        )
        part.name = effective_name

    return_url = f"{settings.frontend_url.rstrip('/')}/sign/{token}?docusign_event=returned"
    signing_url = await adapter.create_recipient_view(
        envelope_id=req.provider_envelope_id,
        recipient_email=part.email,
        recipient_name=effective_name,
        client_user_id=f"clausen-{idx}",
        return_url=return_url,
        credentials=creds,
    )
    ip, ua = _client_info(request)
    await record_audit_log(
        db,
        action="signature.docusign_launched",
        resource_type="signature_request",
        resource_id=req.id,
        organization_id=req.organization_id,
        actor_type="external_signer" if part.participant_type != "internal" else "user",
        actor_user_id=part.user_id,
        ip_address=ip,
        user_agent=ua,
        metadata={
            "signer_name": effective_name,
            "signer_email": part.email,
            "contract_id": str(contract.id),
        },
    )
    await db.commit()
    return {"signing_url": signing_url}


@router.post("/{token}/docusign/sync")
async def sync_docusign_after_return(
    token: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Verify actual signing status from DocuSign Demo API and advance sequential flow."""
    import secrets
    from datetime import timedelta

    part, req, contract, _ = await _load_token_context(db, token)
    if not req.provider_envelope_id:
        raise AppError("DocuSign envelope ID missing.", code="ENVELOPE_MISSING", status_code=422)

    creds = await _load_docusign_creds(db, req)
    adapter = DocuSignSandboxAdapter()
    ds_signers = await adapter.get_envelope_recipients(
        envelope_id=req.provider_envelope_id, credentials=creds
    )
    me = next(
        (s for s in ds_signers if (s.get("email") or "").lower() == part.email.lower()),
        None,
    )
    ds_status = (me or {}).get("status", "").lower()
    now = datetime.now(UTC)
    ip, ua = _client_info(request)

    if ds_status == "completed" and part.status != "signed":
        part.status = "signed"
        part.signed_at = now
        if part.participant_type != "internal":
            part.post_sign_expires_at = now + timedelta(minutes=5)
        db.add(
            SignatureEvent(
                organization_id=req.organization_id,
                signature_request_id=req.id,
                participant_id=part.id,
                event_type="signed",
                provider_event_id=f"docusign_sync_{uuid7().hex[:12]}",
                raw_payload={"email": part.email, "docusign_status": ds_status, "ip": ip},
                occurred_at=now,
            )
        )
        await record_audit_log(
            db,
            action="signature.signed",
            resource_type="signature_request",
            resource_id=req.id,
            organization_id=req.organization_id,
            actor_type="external_signer" if part.participant_type != "internal" else "user",
            actor_user_id=part.user_id,
            ip_address=ip,
            user_agent=ua,
            metadata={
                "signer_name": part.name,
                "signer_email": part.email,
                "provider": "docusign",
                "contract_id": str(contract.id),
            },
        )
        # Mark internal user's signature_requested notification as read
        if part.user_id:
            from sqlalchemy import update

            from app.modules.notifications.models import Notification

            await db.execute(
                update(Notification)
                .where(
                    Notification.organization_id == req.organization_id,
                    Notification.recipient_user_id == part.user_id,
                    Notification.entity_id == contract.id,
                    Notification.event_type == "signature_requested",
                    Notification.is_read.is_(False),
                )
                .values(is_read=True)
            )

        all_parts = (
            (
                await db.execute(
                    select(SignatureParticipant)
                    .where(
                        SignatureParticipant.organization_id == req.organization_id,
                        SignatureParticipant.signature_request_id == req.id,
                    )
                    .order_by(SignatureParticipant.routing_order.asc())
                )
            )
            .scalars()
            .all()
        )
        signers = [p for p in all_parts if p.role == "signer"]
        all_signed = all(p.status == "signed" for p in signers)
        # ALWAYS pull the live signed PDF from DocuSign immediately after EVERY signer
        # finishes — so the counterparty previews the internal party's signature, and
        # Download Agreement (PDF) always reflects all signatures applied so far!
        signed_pdf = await adapter.download_combined_pdf(
            envelope_id=req.provider_envelope_id, credentials=creds
        )
        if signed_pdf:
            from app.core.deps import TenantContext
            from app.modules.organizations.models import OrganizationMembership

            creator = await db.get(User, req.created_by_user_id)
            org = await db.get(Organization, req.organization_id)
            mem = (
                await db.execute(
                    select(OrganizationMembership)
                    .where(
                        OrganizationMembership.organization_id == req.organization_id,
                        OrganizationMembership.user_id == req.created_by_user_id,
                    )
                    .limit(1)
                )
            ).scalar_one_or_none()
            if creator and org and mem:
                sys_ctx = TenantContext(
                    user_id=creator.id,
                    organization_id=org.id,
                    membership_id=mem.id,
                    session_id=UUID(int=0),
                    is_owner=bool(mem.is_owner),
                    user=creator,
                    organization=org,
                    membership=mem,
                    ip_address=ip,
                    user_agent=ua,
                    request_id=None,
                )
                prev_doc_id = None
                if req.signed_document_version_id:
                    prev_sver = await db.get(DocumentVersion, req.signed_document_version_id)
                    if prev_sver:
                        prev_doc_id = prev_sver.document_id
                signed_doc, signed_ver = await doc_service.create_system_document(
                    db,
                    ctx=sys_ctx,
                    title=(
                        f"{contract.title} (Executed via DocuSign)"
                        if all_signed
                        else f"{contract.title} (Partially Signed via DocuSign)"
                    ),
                    filename=(
                        f"{contract.contract_number}_executed.pdf"
                        if all_signed
                        else f"{contract.contract_number}_partially_signed.pdf"
                    ),
                    mime_type="application/pdf",
                    data=signed_pdf,
                    document_type="signed_copy",
                    contract_id=contract.id,
                    source_type="signed",
                    existing_document_id=prev_doc_id,
                )
                if all_signed and signed_doc is not None:
                    signed_doc.title = f"{contract.title} (Executed via DocuSign)"
                req.signed_document_version_id = signed_ver.id

        if all_signed:
            req.status = "completed"
            req.completed_at = now
        else:
            req.status = "partially_signed"
            if (req.signing_order or "sequential") == "sequential":
                next_waiting = next((p for p in signers if p.status == "waiting"), None)
                if next_waiting is not None:
                    from app.modules.notifications.templates import render_email_html

                    org = await db.get(Organization, req.organization_id)
                    raw_next_token = secrets.token_urlsafe(32)
                    next_waiting.access_token_hash = sha256_hex(raw_next_token)
                    next_waiting.access_expires_at = now + timedelta(days=14)
                    next_waiting.status = "sent"
                    next_waiting.otp_required = True
                    next_link = f"{settings.frontend_url.rstrip('/')}/sign/{raw_next_token}"
                    org_name = org.name if org else "Clausen"
                    await enqueue_and_send_email(
                        db,
                        recipient_email=next_waiting.email,
                        subject=(
                            f"Signature requested: {contract.contract_number} — {contract.title}"
                        ),
                        template_key="signature_invitation",
                        html_body=render_email_html(
                            title="Your signature is requested",
                            eyebrow="E-Signature",
                            badge_label=(
                                "Internal Signatory"
                                if next_waiting.participant_type == "internal"
                                else "Counterparty Signatory"
                            ),
                            badge_tone="info",
                            greeting=f"Hello {next_waiting.name},",
                            intro=(
                                f"<strong>{html.escape(org_name)}</strong> has signed and invited "
                                f"you to review and electronically sign the agreement below."
                            ),
                            details=[
                                ("Contract Number", contract.contract_number),
                                ("Agreement Title", contract.title),
                            ],
                            cta_label="Review & Sign Contract",
                            cta_url=next_link,
                        ),
                        text_body=(
                            f"Hello {next_waiting.name},\n\n"
                            f"{org_name} has signed and invited you to sign "
                            f"{contract.contract_number} — {contract.title}.\n"
                            f"Open secure signing portal: {next_link}\n"
                        ),
                        organization_id=req.organization_id,
                        aggregate_type="signature_request",
                        aggregate_id=req.id,
                    )
        await db.commit()

    return {
        "docusign_status": ds_status,
        "participant_status": part.status,
        "envelope_status": req.status,
        "post_sign_expires_at": part.post_sign_expires_at.isoformat()
        if part.post_sign_expires_at
        else None,
    }


@router.post("/{token}/otp/send")
async def send_signing_otp(
    token: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    import secrets
    from datetime import timedelta

    part, req, contract, _ = await _load_token_context(db, token)
    otp_code = f"{secrets.randbelow(900000) + 100000}"
    part.otp_code_hash = sha256_hex(otp_code)
    part.otp_expires_at = datetime.now(UTC) + timedelta(minutes=10)
    from app.modules.notifications.templates import render_email_html

    await enqueue_and_send_email(
        db,
        recipient_email=part.email,
        subject=f"Your Clausen signing verification code: {otp_code}",
        template_key="signing_otp",
        html_body=render_email_html(
            title="Verify your identity to sign",
            eyebrow="One-Time Code",
            badge_label="Security Verification",
            badge_tone="info",
            greeting=f"Hello {part.name},",
            intro=(
                f"Enter the verification code below to access and sign "
                f"<strong>{html.escape(contract.contract_number)} — "
                f"{html.escape(contract.title)}</strong>."
            ),
            otp_code=otp_code,
            note="This code expires in 10 minutes. Never share it with anyone.",
        ),
        text_body=(
            f"Hello {part.name},\n\n"
            f"Your verification code to sign {contract.contract_number} — {contract.title} "
            f"is: {otp_code}\nExpires in 10 minutes.\n"
        ),
        organization_id=req.organization_id,
        aggregate_type="signature_request",
        aggregate_id=req.id,
    )
    ip, ua = _client_info(request)
    await record_audit_log(
        db,
        action="signature.otp_sent",
        resource_type="signature_request",
        resource_id=req.id,
        organization_id=req.organization_id,
        actor_type="external_signer" if part.participant_type != "internal" else "user",
        actor_user_id=part.user_id,
        ip_address=ip,
        user_agent=ua,
        metadata={"signer_email": part.email, "contract_id": str(contract.id)},
    )
    await db.commit()
    return {"sent": True, "email": part.email, "expires_in_seconds": 600}


@router.post("/{token}/otp/verify")
async def verify_signing_otp(
    token: str,
    payload: OtpVerifyPayload,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    import hmac

    part, req, contract, _ = await _load_token_context(db, token)
    now = datetime.now(UTC)
    if not part.otp_code_hash or not part.otp_expires_at:
        raise AppError("Request a verification code first.", code="OTP_NOT_SENT", status_code=422)
    exp = part.otp_expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=UTC)
    if exp < now:
        raise AppError(
            "Verification code expired. Request a new one.", code="OTP_EXPIRED", status_code=422
        )
    if not hmac.compare_digest(sha256_hex(payload.code.strip()), part.otp_code_hash):
        raise AppError("Invalid verification code.", code="OTP_INVALID", status_code=422)
    part.otp_verified_at = now
    ip, ua = _client_info(request)
    await record_audit_log(
        db,
        action="signature.otp_verified",
        resource_type="signature_request",
        resource_id=req.id,
        organization_id=req.organization_id,
        actor_type="external_signer" if part.participant_type != "internal" else "user",
        actor_user_id=part.user_id,
        ip_address=ip,
        user_agent=ua,
        metadata={"signer_email": part.email, "contract_id": str(contract.id)},
    )
    await db.commit()
    return {"verified": True}


@router.post("/{token}/complete")
async def complete_signing(
    token: str,
    payload: SignCompletePayload,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    part, req, contract, ver = await _load_token_context(db, token)
    if part.otp_required and not part.otp_verified_at:
        raise AppError(
            "Verify the one-time email code before signing.",
            code="OTP_REQUIRED",
            status_code=403,
        )
    if req.status in ("declined", "cancelled"):
        raise AppError(
            "This signature request is no longer active.",
            code="ENVELOPE_CLOSED",
            status_code=409,
        )
    if part.status == "signed":
        raise AppError(
            "You have already signed this document.",
            code="ALREADY_SIGNED",
            status_code=409,
        )
    if not payload.consent_accepted:
        raise AppError(
            "You must confirm consent to sign electronically.",
            code="CONSENT_REQUIRED",
            status_code=422,
        )

    if payload.signature_type == "draw":
        img = (payload.signature_image_data or "").strip()
        if not img.startswith("data:image/png;base64,") or len(img) > _MAX_SIG_IMAGE_LEN:
            raise AppError(
                "Draw a valid signature before submitting.",
                code="INVALID_SIGNATURE_IMAGE",
                status_code=422,
            )
    else:
        if len(payload.typed_name.strip()) < 2:
            raise AppError(
                "Enter your full legal name to sign.",
                code="INVALID_TYPED_NAME",
                status_code=422,
            )

    from datetime import timedelta

    ip, ua = _client_info(request)
    now = datetime.now(UTC)
    my_party = "internal" if part.participant_type == "internal" else "counterparty"

    part.status = "signed"
    part.signed_at = now
    part.post_sign_expires_at = now + timedelta(minutes=5)
    part.signature_data = {
        "signature_type": payload.signature_type,
        "typed_name": payload.typed_name.strip() or part.name,
        "signature_image_data": payload.signature_image_data
        if payload.signature_type == "draw"
        else None,
        "field_values": payload.field_values,
        "consent_accepted": True,
        "ip_address": ip,
        "user_agent": ua,
        "signed_at": now.isoformat(),
    }

    db.add(
        SignatureEvent(
            organization_id=req.organization_id,
            signature_request_id=req.id,
            participant_id=part.id,
            event_type="signed",
            provider_event_id=f"portal_sign_{uuid7().hex[:12]}",
            raw_payload={"email": part.email, "ip": ip, "mode": payload.signature_type},
            occurred_at=now,
        )
    )
    await record_audit_log(
        db,
        action="signature.signed",
        resource_type="signature_request",
        resource_id=req.id,
        organization_id=req.organization_id,
        actor_type="external_signer" if my_party == "counterparty" else "user",
        actor_user_id=part.user_id,
        ip_address=ip,
        user_agent=ua,
        metadata={
            "signer_name": part.name,
            "signer_email": part.email,
            "party_role": my_party,
            "signature_type": payload.signature_type,
            "contract_id": str(contract.id),
        },
    )

    all_parts = (
        (
            await db.execute(
                select(SignatureParticipant)
                .where(
                    SignatureParticipant.organization_id == req.organization_id,
                    SignatureParticipant.signature_request_id == req.id,
                )
                .order_by(SignatureParticipant.routing_order.asc())
            )
        )
        .scalars()
        .all()
    )
    signers = [p for p in all_parts if p.role == "signer"]
    all_signed = bool(signers) and all(p.status == "signed" for p in signers)

    if all_signed:
        req.status = "completed"
        req.completed_at = now
        participants_summary = [
            {
                "name": p.name,
                "email": p.email,
                "participant_type": p.participant_type,
                "signed_at": p.signed_at.isoformat() if p.signed_at else "",
                "signature_data": p.signature_data or {},
            }
            for p in signers
        ]
        signed_pdf, cert_pdf = await asyncio.to_thread(
            render_executed_signature_packet_pdf,
            title=contract.title,
            contract_number=contract.contract_number,
            original_text=ver.extracted_text or contract.title,
            participants_summary=participants_summary,
            placement_mode=req.signing_placement_mode or "footer",
            is_sandbox=req.is_sandbox,
        )

        # Store signed PDF and certificate as immutable system documents on this contract
        from app.core.deps import TenantContext
        from app.modules.organizations.models import OrganizationMembership

        creator = await db.get(User, req.created_by_user_id)
        org = await db.get(Organization, req.organization_id)
        mem = (
            await db.execute(
                select(OrganizationMembership)
                .where(
                    OrganizationMembership.organization_id == req.organization_id,
                    OrganizationMembership.user_id == req.created_by_user_id,
                )
                .limit(1)
            )
        ).scalar_one_or_none()
        if creator and org and mem:
            sys_ctx = TenantContext(
                user_id=creator.id,
                organization_id=org.id,
                membership_id=mem.id,
                session_id=UUID(int=0),
                is_owner=bool(mem.is_owner),
                user=creator,
                organization=org,
                membership=mem,
                ip_address=ip,
                user_agent=ua,
                request_id=None,
            )
            _, signed_ver = await doc_service.create_system_document(
                db,
                ctx=sys_ctx,
                title=f"{contract.title} (Signed)",
                filename=f"{contract.contract_number}_signed.pdf",
                mime_type="application/pdf",
                data=signed_pdf,
                document_type="signed_copy",
                contract_id=contract.id,
                source_type="signed",
            )
            _, cert_ver = await doc_service.create_system_document(
                db,
                ctx=sys_ctx,
                title=f"{contract.title} — Signature Certificate",
                filename=f"{contract.contract_number}_certificate.pdf",
                mime_type="application/pdf",
                data=cert_pdf,
                document_type="signature_certificate",
                contract_id=contract.id,
                source_type="signed",
            )
            req.signed_document_version_id = signed_ver.id
            req.certificate_document_version_id = cert_ver.id

        await record_audit_log(
            db,
            action="signature.completed",
            resource_type="signature_request",
            resource_id=req.id,
            organization_id=req.organization_id,
            actor_type="system",
            metadata={
                "contract_id": str(contract.id),
                "contract_number": contract.contract_number,
                "signers": [p.email for p in signers],
            },
        )
        # Notify all signers that execution is complete
        from app.modules.notifications.templates import render_email_html

        contract_url = f"{settings.frontend_url.rstrip('/')}/contracts/{contract.id}"
        for p in signers:
            is_internal = p.participant_type == "internal"
            await enqueue_and_send_email(
                db,
                recipient_email=p.email,
                subject=f"Completed: {contract.contract_number} — {contract.title}",
                template_key="signature_completed",
                html_body=render_email_html(
                    title="Contract fully executed",
                    eyebrow="Execution Complete",
                    badge_label="Completed",
                    badge_tone="success",
                    greeting=f"Hello {p.name},",
                    intro=(
                        "All required signatories have completed signing the agreement below."
                    ),
                    details=[
                        ("Contract Number", contract.contract_number),
                        ("Agreement Title", contract.title),
                        ("Signatories", ", ".join(s.name for s in signers)),
                    ],
                    cta_label="Open Contract in Clausen" if is_internal else None,
                    cta_url=contract_url if is_internal else None,
                    note=(
                        "The executed document and audit certificate are securely "
                        "archived in Clausen."
                    ),
                ),
                text_body=(
                    f"Hello {p.name},\n\n"
                    f"All required parties have signed {contract.contract_number}"
                    f" — {contract.title}."
                    + (f"\nOpen contract: {contract_url}\n" if is_internal else "\n")
                ),
                organization_id=req.organization_id,
                aggregate_type="signature_request",
                aggregate_id=req.id,
            )
    else:
        req.status = "partially_signed"
        # Strict sequential delivery: notify the next waiting signer (e.g., counterparty)
        # only AFTER the previous party (e.g., internal signatory) finishes signing.
        if (req.signing_order or "sequential") == "sequential":
            next_waiting = next(
                (
                    p
                    for p in sorted(signers, key=lambda x: x.routing_order)
                    if p.status == "waiting"
                ),
                None,
            )
            if next_waiting is not None:
                import secrets
                from datetime import timedelta

                from app.modules.notifications.templates import render_email_html

                org = await db.get(Organization, req.organization_id)
                raw_next_token = secrets.token_urlsafe(32)
                next_waiting.access_token_hash = sha256_hex(raw_next_token)
                next_waiting.access_expires_at = now + timedelta(days=14)
                next_waiting.status = "sent"
                next_waiting.otp_required = True
                next_link = f"{settings.frontend_url.rstrip('/')}/sign/{raw_next_token}"
                value_str = (
                    f"{contract.currency} {contract.contract_value:,.2f}"
                    if contract.contract_value is not None
                    else "Not specified"
                )
                eff_str = (
                    contract.effective_date.isoformat() if contract.effective_date else "TBD"
                )
                exp_str = contract.expiry_date.isoformat() if contract.expiry_date else "TBD"
                placement_mode = (
                    req.signing_placement_mode or contract.signing_placement_mode or "footer"
                )
                role_label = (
                    "Internal Signatory"
                    if next_waiting.participant_type == "internal"
                    else "Counterparty Signatory"
                )
                org_name = org.name if org else "Clausen"
                await enqueue_and_send_email(
                    db,
                    recipient_email=next_waiting.email,
                    subject=f"Signature requested: {contract.contract_number} — {contract.title}",
                    template_key="signature_invitation",
                    html_body=render_email_html(
                        title="Your signature is requested",
                        eyebrow="E-Signature",
                        badge_label=role_label,
                        badge_tone="info",
                        greeting=f"Hello {next_waiting.name},",
                        intro=(
                            f"<strong>{html.escape(org_name)}</strong> has signed and invited "
                            f"you to review and electronically sign the agreement below."
                        ),
                        details=[
                            ("Contract Number", contract.contract_number),
                            ("Agreement Title", contract.title),
                            ("Contract Value", value_str),
                            ("Effective / Expiry", f"{eff_str} to {exp_str}"),
                            ("Signature Placement", placement_mode.title()),
                        ],
                        cta_label="Review & Sign Contract",
                        cta_url=next_link,
                        note=(
                            "This secure link expires in 14 days and only grants access to "
                            "review and sign this specific document. You will verify your "
                            "identity with a one-time code before signing."
                        ),
                    ),
                    text_body=(
                        f"Hello {next_waiting.name},\n\n"
                        f"{org_name} has signed and invited you to review and sign "
                        f"{contract.contract_number} — {contract.title}.\n"
                        f"Value: {value_str}\nDates: {eff_str} to {exp_str}\n\n"
                        f"Open secure signing portal: {next_link}\n\n"
                        f"This link expires in 14 days."
                    ),
                    organization_id=req.organization_id,
                    aggregate_type="signature_request",
                    aggregate_id=req.id,
                )
                # Also create an in-app bell notification if the next signer is an internal user
                from sqlalchemy import func as sa_func

                from app.modules.notifications.service import notify_user

                next_uid = next_waiting.user_id
                if not next_uid:
                    next_uid = (
                        await db.execute(
                            select(User.id).where(
                                sa_func.lower(User.email) == next_waiting.email.lower()
                            )
                        )
                    ).scalar_one_or_none()
                if next_uid:
                    await notify_user(
                        db,
                        organization_id=req.organization_id,
                        recipient_user_id=next_uid,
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

    await db.commit()
    return {
        "status": part.status,
        "envelope_status": req.status,
        "signed_at": part.signed_at.isoformat() if part.signed_at else None,
        "post_sign_expires_at": part.post_sign_expires_at.isoformat()
        if part.post_sign_expires_at
        else None,
        "all_signed": all_signed,
    }


@router.post("/{token}/decline")
async def decline_signing(
    token: str,
    payload: SignDeclinePayload,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    part, req, contract, _ = await _load_token_context(db, token)
    if req.status in ("completed", "declined", "cancelled"):
        raise AppError(
            "This signature request is already closed.",
            code="ENVELOPE_CLOSED",
            status_code=409,
        )
    ip, ua = _client_info(request)
    now = datetime.now(UTC)
    my_party = "internal" if part.participant_type == "internal" else "counterparty"
    part.status = "declined"
    part.decline_reason = payload.reason.strip() or None
    req.status = "declined"

    db.add(
        SignatureEvent(
            organization_id=req.organization_id,
            signature_request_id=req.id,
            participant_id=part.id,
            event_type="declined",
            provider_event_id=f"portal_decline_{uuid7().hex[:12]}",
            raw_payload={"email": part.email, "reason": part.decline_reason, "ip": ip},
            occurred_at=now,
        )
    )
    await record_audit_log(
        db,
        action="signature.declined",
        resource_type="signature_request",
        resource_id=req.id,
        organization_id=req.organization_id,
        actor_type="external_signer" if my_party == "counterparty" else "user",
        actor_user_id=part.user_id,
        ip_address=ip,
        user_agent=ua,
        metadata={
            "signer_name": part.name,
            "signer_email": part.email,
            "party_role": my_party,
            "reason": part.decline_reason,
            "contract_id": str(contract.id),
        },
    )

    creator = await db.get(User, req.created_by_user_id)
    if creator:
        from app.modules.notifications.templates import render_email_html

        contract_url = f"{settings.frontend_url.rstrip('/')}/contracts/{contract.id}"
        await enqueue_and_send_email(
            db,
            recipient_email=creator.email,
            subject=f"Declined: {contract.contract_number} — {contract.title}",
            template_key="signature_declined",
            html_body=render_email_html(
                title="Signature request declined",
                eyebrow="Signature Declined",
                badge_label="Action Required",
                badge_tone="danger",
                greeting=f"Hello {creator.full_name or creator.email},",
                intro="A signatory has declined to execute the following agreement.",
                details=[
                    ("Contract Number", contract.contract_number),
                    ("Agreement Title", contract.title),
                    ("Declined By", f"{part.name} ({part.email})"),
                    ("Reason", part.decline_reason or "Not provided"),
                ],
                cta_label="Open Contract in Clausen",
                cta_url=contract_url,
                note=(
                    "Please review the reason and re-initiate execution after "
                    "any required updates."
                ),
            ),
            text_body=(
                f"{part.name} ({part.email}) declined to sign {contract.contract_number}"
                f" — {contract.title}.\n"
                f"Reason: {part.decline_reason or 'Not provided'}\n"
                f"Open contract: {contract_url}\n"
            ),
            organization_id=req.organization_id,
            aggregate_type="signature_request",
            aggregate_id=req.id,
        )

    await db.commit()
    return {"status": "declined", "envelope_status": req.status}
