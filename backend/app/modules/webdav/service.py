"""WebDAV session tokens, exclusive locking with expiration, and atomic auto-versioning."""

import asyncio
import hashlib
import re
import secrets
from datetime import UTC, datetime, timedelta
from email.utils import format_datetime
from uuid import UUID
from xml.etree import ElementTree as ET

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import set_tenant_context
from app.core.deps import TenantContext
from app.core.exceptions import AppError, AuthenticationError, AuthorizationError, NotFoundError
from app.core.security import sha256_hex, uuid7
from app.core.storage import get_storage_adapter
from app.modules.audit.service import record_audit_log
from app.modules.auth.models import User
from app.modules.documents.models import Document, DocumentVersion
from app.modules.documents.processor import extract_text_and_pages
from app.modules.documents.service import _build_storage_key, _sanitize_filename
from app.modules.organizations.models import Organization, OrganizationMembership
from app.modules.rbac.deps import ensure_resource_permission
from app.modules.webdav.models import WebDavEditToken, WebDavLock

DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def _now() -> datetime:
    return datetime.now(UTC)


def _format_http_date(dt: datetime) -> str:
    return format_datetime(dt.astimezone(UTC), usegmt=True)


def _etag_for(version: DocumentVersion) -> str:
    return f'"{version.sha256_checksum[:32]}-v{version.version_number}"'


def _extract_lock_token(header_val: str | None) -> str | None:
    if not header_val:
        return None
    m = re.search(r"opaquelocktoken:([A-Za-z0-9\-_]+)", header_val)
    if m:
        return f"opaquelocktoken:{m.group(1)}"
    cleaned = header_val.strip().strip("<>()")
    return cleaned or None


def _parse_timeout_header(timeout_header: str | None) -> int:
    default = settings.webdav_lock_timeout_seconds
    if not timeout_header:
        return default
    m = re.search(r"Second-(\d+)", timeout_header, re.IGNORECASE)
    if not m:
        return default
    return max(60, min(86400, int(m.group(1))))


def _parse_lock_owner_xml(body: bytes, fallback: str) -> str:
    if not body:
        return fallback
    try:
        root = ET.fromstring(body)
        for el in root.iter():
            tag = el.tag.split("}")[-1].lower()
            if tag in ("owner", "href") and el.text and el.text.strip():
                return el.text.strip()[:200]
    except ET.ParseError:
        pass
    return fallback


async def get_active_lock(
    db: AsyncSession, *, organization_id: UUID, document_id: UUID
) -> WebDavLock | None:
    """Return unexpired lock for a document, releasing stale locks automatically."""
    now = _now()
    locks = (
        (
            await db.execute(
                select(WebDavLock)
                .where(
                    WebDavLock.organization_id == organization_id,
                    WebDavLock.document_id == document_id,
                    WebDavLock.released_at.is_(None),
                )
                .order_by(WebDavLock.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    active: WebDavLock | None = None
    for lock in locks:
        exp = lock.expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=UTC)
        if exp <= now:
            lock.released_at = now
        elif active is None:
            active = lock
        else:
            lock.released_at = now
    await db.flush()
    return active


def serialize_lock(lock: WebDavLock | None) -> dict | None:
    if not lock:
        return None
    return {
        "id": str(lock.id),
        "lock_token": lock.lock_token,
        "owner_user_id": str(lock.owner_user_id),
        "owner_display_name": lock.owner_display_name,
        "scope": lock.scope,
        "expires_at": lock.expires_at.isoformat(),
        "created_at": lock.created_at.isoformat(),
    }


async def create_webdav_session(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    document_id: UUID,
    can_write: bool = True,
) -> dict:
    """Create a scoped, expiring opaque WebDAV edit token for desktop applications."""
    perm = "documents:document:write" if can_write else "documents:document:read"
    doc = (
        await db.execute(
            select(Document).where(
                Document.id == document_id,
                Document.organization_id == ctx.organization_id,
                Document.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if not doc:
        raise NotFoundError("Document not found.")

    await ensure_resource_permission(
        db,
        ctx=ctx,
        permission_code=perm,
        resource_type="document",
        resource_id=doc.id,
    )

    if not doc.current_version_id:
        raise AppError(
            "This document has no uploaded version yet.",
            code="NO_DOCUMENT_VERSION",
            status_code=422,
        )
    cur_ver = await db.get(DocumentVersion, doc.current_version_id)
    if not cur_ver or cur_ver.upload_status != "uploaded":
        raise AppError(
            "The current document version is not ready for editing.",
            code="DOCUMENT_NOT_READY",
            status_code=422,
        )

    safe_name = _sanitize_filename(cur_ver.original_filename or f"{doc.title}.docx")
    raw_token = secrets.token_urlsafe(32)
    expires_at = _now() + timedelta(minutes=settings.webdav_token_ttl_minutes)

    db.add(
        WebDavEditToken(
            organization_id=ctx.organization_id,
            document_id=doc.id,
            user_id=ctx.user_id,
            token_hash=sha256_hex(raw_token),
            filename=safe_name,
            can_write=can_write,
            expires_at=expires_at,
        )
    )
    active_lock = await get_active_lock(db, organization_id=ctx.organization_id, document_id=doc.id)
    await record_audit_log(
        db,
        action="document.webdav.session_created",
        resource_type="document",
        resource_id=doc.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        metadata={"filename": safe_name, "can_write": can_write},
    )
    await db.commit()

    base = settings.public_api_url.rstrip("/")
    webdav_url = f"{base}{settings.api_v1_prefix}/webdav/{raw_token}/{safe_name}"
    lower = safe_name.lower()
    if lower.endswith((".docx", ".doc", ".rtf")):
        office_uri = f"ms-word:ofe|u|{webdav_url}"
    elif lower.endswith((".xlsx", ".xls")):
        office_uri = f"ms-excel:ofe|u|{webdav_url}"
    elif lower.endswith((".pptx", ".ppt")):
        office_uri = f"ms-powerpoint:ofe|u|{webdav_url}"
    else:
        office_uri = webdav_url

    locked_by_other = bool(active_lock and active_lock.owner_user_id != ctx.user_id)
    return {
        "document_id": str(doc.id),
        "filename": safe_name,
        "webdav_url": webdav_url,
        "office_uri": office_uri,
        "expires_at": expires_at.isoformat(),
        "can_write": can_write and not locked_by_other,
        "locked_by_other": locked_by_other,
        "active_lock": serialize_lock(active_lock),
    }


async def force_release_lock(db: AsyncSession, *, ctx: TenantContext, document_id: UUID) -> dict:
    """Release an active WebDAV lock (lock owner or document admin)."""
    doc = (
        await db.execute(
            select(Document).where(
                Document.id == document_id,
                Document.organization_id == ctx.organization_id,
                Document.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if not doc:
        raise NotFoundError("Document not found.")

    lock = await get_active_lock(db, organization_id=ctx.organization_id, document_id=doc.id)
    if not lock:
        return {"released": False}

    if lock.owner_user_id != ctx.user_id:
        await ensure_resource_permission(
            db,
            ctx=ctx,
            permission_code="documents:document:write",
            resource_type="document",
            resource_id=doc.id,
        )

    lock.released_at = _now()
    await record_audit_log(
        db,
        action="document.webdav.lock_released",
        resource_type="document",
        resource_id=doc.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        metadata={"lock_owner_user_id": str(lock.owner_user_id)},
    )
    await db.commit()
    return {"released": True}


async def resolve_edit_token(
    db: AsyncSession, *, raw_token: str
) -> tuple[WebDavEditToken, Document, DocumentVersion, User]:
    """Authenticate an opaque WebDAV token and bind PostgreSQL RLS tenant context."""
    now = _now()
    token_row = (
        await db.execute(
            select(WebDavEditToken).where(
                WebDavEditToken.token_hash == sha256_hex(raw_token),
                WebDavEditToken.revoked_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if not token_row:
        raise AuthenticationError("Invalid or revoked WebDAV editing link.")

    exp = token_row.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=UTC)
    if exp <= now:
        raise AuthenticationError("WebDAV editing link has expired.")

    await set_tenant_context(db, token_row.organization_id)
    token_row.last_used_at = now

    doc = (
        await db.execute(
            select(Document).where(
                Document.id == token_row.document_id,
                Document.organization_id == token_row.organization_id,
                Document.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if not doc or not doc.current_version_id:
        raise NotFoundError("Document not found.")

    ver = await db.get(DocumentVersion, doc.current_version_id)
    if not ver or ver.upload_status != "uploaded":
        raise NotFoundError("Document version unavailable.")

    user = await db.get(User, token_row.user_id)
    if not user or not user.is_active:
        raise AuthenticationError("User account is inactive or missing.")

    membership = (
        await db.execute(
            select(OrganizationMembership).where(
                OrganizationMembership.organization_id == token_row.organization_id,
                OrganizationMembership.user_id == user.id,
                OrganizationMembership.status == "active",
            )
        )
    ).scalar_one_or_none()
    if not membership:
        raise AuthorizationError(
            "Active organization membership is required to access this document."
        )

    return token_row, doc, ver, user


async def acquire_or_refresh_lock(
    db: AsyncSession,
    *,
    token_row: WebDavEditToken,
    doc: Document,
    user: User,
    timeout_header: str | None,
    if_header: str | None,
    body: bytes,
) -> WebDavLock:
    """Acquire exclusive lock or refresh owned lock; return 423 if locked by someone else."""
    if not token_row.can_write:
        raise AuthorizationError("Read only editing link cannot acquire write locks.")

    now = _now()
    timeout_sec = _parse_timeout_header(timeout_header)
    existing = await get_active_lock(db, organization_id=doc.organization_id, document_id=doc.id)
    supplied_token = _extract_lock_token(if_header)

    if existing:
        if existing.owner_user_id == user.id or (
            supplied_token and existing.lock_token == supplied_token
        ):
            existing.timeout_seconds = timeout_sec
            existing.expires_at = now + timedelta(seconds=timeout_sec)
            await db.commit()
            return existing
        raise AppError(
            f"Document is currently being edited by {existing.owner_display_name}.",
            code="DOCUMENT_LOCKED",
            status_code=423,
            details=[serialize_lock(existing)] if serialize_lock(existing) else [],
        )

    owner_name = _parse_lock_owner_xml(body, user.full_name or user.email)
    lock = WebDavLock(
        organization_id=doc.organization_id,
        document_id=doc.id,
        lock_token=f"opaquelocktoken:{uuid7()}",
        owner_user_id=user.id,
        owner_display_name=owner_name,
        owner_href=user.email,
        scope="exclusive",
        depth="0",
        timeout_seconds=timeout_sec,
        expires_at=now + timedelta(seconds=timeout_sec),
    )
    db.add(lock)
    await record_audit_log(
        db,
        action="document.webdav.locked",
        resource_type="document",
        resource_id=doc.id,
        organization_id=doc.organization_id,
        actor_user_id=user.id,
        metadata={"lock_token": lock.lock_token, "timeout_seconds": timeout_sec},
    )
    await db.commit()
    return lock


async def release_lock_by_token(
    db: AsyncSession,
    *,
    doc: Document,
    user: User,
    lock_token_header: str | None,
) -> bool:
    """Release lock matching Lock-Token header."""
    supplied = _extract_lock_token(lock_token_header)
    existing = await get_active_lock(db, organization_id=doc.organization_id, document_id=doc.id)
    if not existing:
        return True
    if supplied and existing.lock_token != supplied:
        raise AppError(
            "Lock token does not match active lock.",
            code="LOCK_CONFLICT",
            status_code=423,
        )
    if existing.owner_user_id != user.id:
        raise AuthorizationError("Cannot release another user's lock.")
    existing.released_at = _now()
    await record_audit_log(
        db,
        action="document.webdav.unlocked",
        resource_type="document",
        resource_id=doc.id,
        organization_id=doc.organization_id,
        actor_user_id=user.id,
    )
    await db.commit()
    return True


async def save_webdav_put(
    db: AsyncSession,
    *,
    token_row: WebDavEditToken,
    doc: Document,
    current_ver: DocumentVersion,
    user: User,
    data: bytes,
    if_header: str | None,
    content_type: str | None,
) -> tuple[DocumentVersion, bool]:
    """Validate and atomically store a new immutable document version from WebDAV PUT.

    Returns (version, created_new_version).
    """
    if not token_row.can_write:
        raise AuthorizationError("Read only editing link cannot save changes.")
    if doc.document_type == "executed_contract":
        raise AuthorizationError(
            "Executed contract documents are immutable and cannot be overwritten via WebDAV."
        )
    if not data:
        raise AppError(
            "Refusing to save an empty document.",
            code="EMPTY_DOCUMENT",
            status_code=422,
        )
    if len(data) > settings.webdav_max_upload_bytes:
        raise AppError(
            "Document exceeds maximum allowed upload size.",
            code="DOCUMENT_TOO_LARGE",
            status_code=413,
        )

    lower_name = token_row.filename.lower()
    if lower_name.endswith(".docx") and not data.startswith(b"PK\x03\x04"):
        raise AppError(
            "Invalid DOCX payload. Original version was preserved.",
            code="INVALID_DOCX",
            status_code=422,
        )

    # Check lock ownership before accepting write
    active_lock = await get_active_lock(db, organization_id=doc.organization_id, document_id=doc.id)
    supplied_token = _extract_lock_token(if_header)
    if (
        active_lock
        and active_lock.owner_user_id != user.id
        and (not supplied_token or active_lock.lock_token != supplied_token)
    ):
        raise AppError(
            f"Document is locked by {active_lock.owner_display_name}.",
            code="DOCUMENT_LOCKED",
            status_code=423,
            details=[serialize_lock(active_lock)] if serialize_lock(active_lock) else [],
        )

    checksum = hashlib.sha256(data).hexdigest()
    # Skip duplicate version creation when Word sends identical trailing PUTs.
    if checksum == current_ver.sha256_checksum:
        return current_ver, False

    # Lock parent document row so concurrent saves allocate sequential version numbers cleanly.
    locked_doc = (
        await db.execute(
            select(Document)
            .where(Document.id == doc.id, Document.organization_id == doc.organization_id)
            .with_for_update()
        )
    ).scalar_one()

    org = await db.get(Organization, doc.organization_id)
    if org and org.storage_used_bytes + len(data) > org.storage_quota_bytes:
        raise AppError(
            "Organization storage quota exceeded.",
            code="STORAGE_QUOTA_EXCEEDED",
            status_code=413,
        )

    max_ver = (
        await db.execute(
            select(func.coalesce(func.max(DocumentVersion.version_number), 0)).where(
                DocumentVersion.organization_id == doc.organization_id,
                DocumentVersion.document_id == doc.id,
            )
        )
    ).scalar_one()
    next_num = int(max_ver) + 1
    mime = content_type or current_ver.mime_type or DOCX_MIME
    if lower_name.endswith(".docx"):
        mime = DOCX_MIME

    storage_key = _build_storage_key(doc.organization_id, doc.id, next_num, token_row.filename)
    storage = get_storage_adapter()
    # Persist bytes to a NEW immutable storage key before touching DB head pointer.
    await asyncio.to_thread(storage.put_bytes, storage_key, data, mime)

    extracted_text = None
    page_count = None
    proc_status = "completed"
    try:
        extracted_text, page_count, _ = await asyncio.to_thread(
            extract_text_and_pages, data, mime, token_row.filename
        )
    except Exception:
        proc_status = "failed"

    new_ver = DocumentVersion(
        organization_id=doc.organization_id,
        document_id=doc.id,
        version_number=next_num,
        original_filename=token_row.filename,
        mime_type=mime,
        file_size_bytes=len(data),
        storage_bucket=settings.s3_bucket_name,
        storage_key=storage_key,
        sha256_checksum=checksum,
        upload_status="uploaded",
        processing_status=proc_status,
        page_count=page_count,
        extracted_text=extracted_text,
        source_type="webdav",
        version_description=f"Saved via desktop application by {user.full_name or user.email}",
        uploaded_by_user_id=user.id,
    )
    db.add(new_ver)
    await db.flush()

    try:
        from app.modules.ai.version_summary import generate_version_summary

        await generate_version_summary(
            db, organization_id=doc.organization_id, version=new_ver, force=True
        )
    except Exception:
        new_ver.ai_summary_status = "failed"

    locked_doc.current_version_id = new_ver.id
    locked_doc.current_version_number = next_num
    locked_doc.updated_at = _now()
    if org:
        org.storage_used_bytes += len(data)

    await record_audit_log(
        db,
        action="document.version.webdav_saved",
        resource_type="document",
        resource_id=doc.id,
        organization_id=doc.organization_id,
        actor_user_id=user.id,
        after_state={
            "version_number": next_num,
            "filename": token_row.filename,
            "file_size_bytes": len(data),
            "sha256_checksum": checksum,
        },
        metadata={
            "actor_name": user.full_name,
            "actor_email": user.email,
            "contract_id": str(doc.contract_id) if doc.contract_id else None,
        },
    )

    # Auto-create a new immutable TemplateVersion when a template_source DOCX is saved via WebDAV
    if locked_doc.document_type == "template_source":
        import html as _html

        from app.modules.templates.models import Template, TemplateVersion
        from app.modules.templates.renderer import extract_placeholders_from_docx
        from app.modules.templates.service import _build_default_schema

        sibling_ver_ids = list(
            (
                await db.execute(
                    select(DocumentVersion.id).where(
                        DocumentVersion.organization_id == doc.organization_id,
                        DocumentVersion.document_id == doc.id,
                    )
                )
            )
            .scalars()
            .all()
        )
        tver_prev = (
            await db.execute(
                select(TemplateVersion)
                .where(
                    TemplateVersion.organization_id == doc.organization_id,
                    TemplateVersion.docx_document_version_id.in_(sibling_ver_ids),
                )
                .order_by(TemplateVersion.version_number.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        if tver_prev:
            tmpl = await db.get(Template, tver_prev.template_id)
            if tmpl and tmpl.organization_id == doc.organization_id:
                keys, plain_txt = await asyncio.to_thread(extract_placeholders_from_docx, data)
                existing_by_key = {
                    str(s.get("key")): s
                    for s in (tver_prev.variables_schema or [])
                    if isinstance(s, dict) and s.get("key")
                }
                merged_schema = []
                for k in keys:
                    if k in existing_by_key:
                        merged_schema.append(existing_by_key[k])
                    else:
                        merged_schema.extend(_build_default_schema([k]))
                max_tver = (
                    await db.execute(
                        select(func.coalesce(func.max(TemplateVersion.version_number), 0)).where(
                            TemplateVersion.organization_id == doc.organization_id,
                            TemplateVersion.template_id == tmpl.id,
                        )
                    )
                ).scalar_one()
                html_paras = "".join(
                    f"<p>{_html.escape(line)}</p>"
                    for line in plain_txt.splitlines()
                    if line.strip()
                )
                new_tver = TemplateVersion(
                    organization_id=doc.organization_id,
                    template_id=tmpl.id,
                    version_number=int(max_tver) + 1,
                    content_json={},
                    content_html=html_paras,
                    docx_document_version_id=new_ver.id,
                    original_filename=token_row.filename,
                    mime_type=mime,
                    change_note=(
                        f"Updated via desktop application (Word / LibreOffice) "
                        f"by {user.full_name or user.email}"
                    ),
                    variables_schema=merged_schema,
                    created_by_user_id=user.id,
                )
                db.add(new_tver)
                await db.flush()
                tmpl.template_format = "docx"
                tmpl.current_version_id = new_tver.id
                await record_audit_log(
                    db,
                    action="template.webdav.saved",
                    resource_type="template",
                    resource_id=tmpl.id,
                    organization_id=doc.organization_id,
                    actor_user_id=user.id,
                    after_state={
                        "version_number": new_tver.version_number,
                        "filename": token_row.filename,
                        "placeholders": keys,
                    },
                    metadata={"actor_name": user.full_name, "actor_email": user.email},
                )

    # Non-destructively regenerate combined PDF when authoritative_merged_pdf is enabled
    if locked_doc.contract_id and locked_doc.document_type != "template_source":
        try:
            from app.modules.contracts.models import Contract
            from app.modules.contracts.router import rebuild_contract_final_pdf

            parent_contract = await db.get(Contract, locked_doc.contract_id)
            if (
                parent_contract
                and parent_contract.organization_id == doc.organization_id
                and parent_contract.authoritative_merged_pdf
                and (
                    parent_contract.primary_document_id == locked_doc.id
                    or locked_doc.document_type == "contract_draft"
                )
            ):
                await rebuild_contract_final_pdf(
                    db,
                    organization_id=doc.organization_id,
                    contract=parent_contract,
                    actor_user_id=user.id,
                    trigger="webdav_save",
                )
        except Exception:
            # Never fail a valid DOCX WebDAV save because PDF regeneration errored
            pass

    await db.commit()
    await db.refresh(new_ver)
    try:
        from app.modules.documents.pdf_render import enqueue_version_pdf_render
        from app.modules.documents.stamp_builder import is_office_convertible

        if is_office_convertible(new_ver.mime_type, new_ver.original_filename):
            enqueue_version_pdf_render(new_ver.id)
    except Exception:
        pass
    return new_ver, True


def build_lock_discovery_xml(lock: WebDavLock | None) -> str:
    if not lock:
        return "<D:lockdiscovery/>"
    return (
        "<D:lockdiscovery>"
        "<D:activelock>"
        "<D:locktype><D:write/></D:locktype>"
        f"<D:lockscope><D:{lock.scope}/></D:lockscope>"
        f"<D:depth>{lock.depth}</D:depth>"
        f"<D:owner><D:href>{lock.owner_display_name}</D:href></D:owner>"
        f"<D:timeout>Second-{lock.timeout_seconds}</D:timeout>"
        f"<D:locktoken><D:href>{lock.lock_token}</D:href></D:locktoken>"
        "</D:activelock>"
        "</D:lockdiscovery>"
    )


def build_propfind_xml(
    *,
    href: str,
    is_collection: bool,
    display_name: str,
    content_length: int = 0,
    content_type: str = DOCX_MIME,
    etag: str = "",
    last_modified: datetime | None = None,
    active_lock: WebDavLock | None = None,
) -> str:
    mod_str = _format_http_date(last_modified or _now())
    res_type = "<D:collection/>" if is_collection else ""
    extra_props = (
        ""
        if is_collection
        else (
            f"<D:getcontentlength>{content_length}</D:getcontentlength>"
            f"<D:getcontenttype>{content_type}</D:getcontenttype>"
            f"<D:getetag>{etag}</D:getetag>"
        )
    )
    return (
        '<?xml version="1.0" encoding="utf-8"?>'
        '<D:multistatus xmlns:D="DAV:">'
        "<D:response>"
        f"<D:href>{href}</D:href>"
        "<D:propstat>"
        "<D:prop>"
        f"<D:displayname>{display_name}</D:displayname>"
        f"<D:resourcetype>{res_type}</D:resourcetype>"
        f"<D:getlastmodified>{mod_str}</D:getlastmodified>"
        f"{extra_props}"
        "<D:supportedlock>"
        "<D:lockentry><D:lockscope><D:exclusive/></D:lockscope>"
        "<D:locktype><D:write/></D:locktype></D:lockentry>"
        "</D:supportedlock>"
        f"{build_lock_discovery_xml(active_lock)}"
        "</D:prop>"
        "<D:status>HTTP/1.1 200 OK</D:status>"
        "</D:propstat>"
        "</D:response>"
        "</D:multistatus>"
    )
