import asyncio
import logging
import re
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.deps import TenantContext
from app.core.exceptions import AppError, NotFoundError
from app.core.pagination import PaginatedResponse, build_pagination
from app.core.security import uuid7
from app.core.storage import ensure_bucket_exists, get_s3_client
from app.modules.audit.service import record_audit_log
from app.modules.contracts.models import Contract
from app.modules.documents.models import (
    Document,
    DocumentAnnotation,
    DocumentComment,
    DocumentVersion,
)
from app.modules.documents.diff_engine import (
    DocxParseError,
    build_rich_text_diff_detailed,
    diff_docx_formatting_detailed,
)
from app.modules.documents.processor import (
    compute_sha256,
    extract_text_and_pages,
)
from app.modules.documents.schemas import (
    ComparisonEngineError,
    DiffHunk,
    DocumentAnnotationCreateRequest,
    DocumentAnnotationItem,
    DocumentCommentCreateRequest,
    DocumentCommentItem,
    DocumentCompareResponse,
    DocumentItem,
    DocumentUpdateRequest,
    DocumentVersionItem,
    DownloadUrlResponse,
    FormatChangeDetail,
    FormatChangeFinding,
    NewVersionUploadIntentRequest,
    PreviewPdfUrlResponse,
    UploadIntentRequest,
    UploadIntentResponse,
    WordDiffToken,
)
from app.modules.organizations.models import Organization
from app.modules.rbac.deps import ensure_resource_permission

logger = logging.getLogger(__name__)
MAX_COMPARE_PDF_PAGES_WARNING = 100

ALLOWED_MIME_TYPES = frozenset(
    {
        "application/pdf",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/msword",
        "text/plain",
        "text/markdown",
        "text/csv",
        "image/png",
        "image/jpeg",
    }
)


def _sanitize_filename(filename: str) -> str:
    # Strip any directory segments before sanitizing characters (path traversal guard)
    base = filename.replace("\\", "/").split("/")[-1].strip()
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", base).lstrip(".")
    cleaned = re.sub(r"\.{2,}", ".", cleaned)
    return cleaned[:160] or "document.bin"


def _build_storage_key(org_id: UUID, doc_id: UUID, version_number: int, filename: str) -> str:
    safe_name = _sanitize_filename(filename)
    return f"orgs/{org_id}/documents/{doc_id}/v{version_number}/{uuid7()}_{safe_name}"


def _version_item(v: DocumentVersion) -> DocumentVersionItem:
    return DocumentVersionItem(
        id=v.id,
        document_id=v.document_id,
        version_number=v.version_number,
        original_filename=v.original_filename,
        mime_type=v.mime_type,
        file_size_bytes=v.file_size_bytes,
        sha256_checksum=v.sha256_checksum,
        upload_status=v.upload_status,
        processing_status=v.processing_status,
        ocr_applied=v.ocr_applied,
        page_count=v.page_count,
        extracted_text=v.extracted_text,
        source_type=v.source_type,
        draft_stage=v.draft_stage or "internal_draft",
        ai_summary=v.ai_summary,
        ai_summary_status=v.ai_summary_status or "none",
        ai_summary_generated_at=v.ai_summary_generated_at,
        ai_summary_model=v.ai_summary_model,
        version_description=v.version_description,
        restored_from_version_id=v.restored_from_version_id,
        rendered_pdf_status=v.rendered_pdf_status or "none",
        rendered_pdf_page_count=v.rendered_pdf_page_count,
        rendered_pdf_error=v.rendered_pdf_error,
        uploaded_by_user_id=v.uploaded_by_user_id,
        created_at=v.created_at,
    )


async def _doc_item(db: AsyncSession, doc: Document) -> DocumentItem:
    current_ver = None
    if doc.current_version_id:
        ver = await db.get(DocumentVersion, doc.current_version_id)
        if ver:
            current_ver = _version_item(ver)
    return DocumentItem(
        id=doc.id,
        organization_id=doc.organization_id,
        contract_id=doc.contract_id,
        title=doc.title,
        document_type=doc.document_type,
        classification=doc.classification,
        current_version_id=doc.current_version_id,
        current_version_number=doc.current_version_number,
        source_template_id=doc.source_template_id,
        source_template_version_id=doc.source_template_version_id,
        current_version=current_ver,
        created_at=doc.created_at,
        updated_at=doc.updated_at,
    )


def _validate_upload_policy(org: Organization, mime_type: str, file_size_bytes: int) -> None:
    if mime_type not in ALLOWED_MIME_TYPES:
        raise AppError(
            (
                f"Unsupported MIME type '{mime_type}'. "
                "Allowed: PDF, DOCX, XLSX, TXT, MD, CSV, PNG, JPEG."
            ),
            code="UNSUPPORTED_FILE_TYPE",
            status_code=422,
        )
    if org.storage_used_bytes + file_size_bytes > org.storage_quota_bytes:
        raise AppError(
            "Organization storage quota exceeded.",
            code="STORAGE_QUOTA_EXCEEDED",
            status_code=413,
        )


def _generate_presigned_put(storage_key: str, mime_type: str) -> str:
    ensure_bucket_exists()
    client = get_s3_client(public=True)
    return client.generate_presigned_url(
        "put_object",
        Params={
            "Bucket": settings.s3_bucket_name,
            "Key": storage_key,
            "ContentType": mime_type,
        },
        ExpiresIn=900,
    )


def _generate_presigned_get(storage_key: str, filename: str, mime_type: str) -> str:
    client = get_s3_client(public=True)
    return client.generate_presigned_url(
        "get_object",
        Params={
            "Bucket": settings.s3_bucket_name,
            "Key": storage_key,
            "ResponseContentDisposition": f'attachment; filename="{_sanitize_filename(filename)}"',
            "ResponseContentType": mime_type,
        },
        ExpiresIn=300,
    )


async def list_documents(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    q: str | None = None,
    contract_id: UUID | None = None,
    document_type: str | None = None,
    page: int = 1,
    page_size: int = 25,
) -> PaginatedResponse[DocumentItem]:
    base = select(Document).where(
        Document.organization_id == ctx.organization_id,
        Document.deleted_at.is_(None),
    )
    if contract_id:
        base = base.where(Document.contract_id == contract_id)
    if document_type:
        base = base.where(Document.document_type == document_type)
    if q:
        q_clean = q.strip()
        pattern = f"%{q_clean}%"
        matching_ver_doc_ids = select(DocumentVersion.document_id).where(
            DocumentVersion.organization_id == ctx.organization_id,
            or_(
                DocumentVersion.original_filename.ilike(pattern),
                DocumentVersion.extracted_text.ilike(pattern),
                DocumentVersion.search_vector.op("@@")(func.plainto_tsquery("english", q_clean)),
            ),
        )
        base = base.where(
            or_(
                Document.title.ilike(pattern),
                Document.id.in_(matching_ver_doc_ids),
            )
        )

    total = (await db.execute(select(func.count()).select_from(base.subquery()))).scalar_one()
    rows = (
        (
            await db.execute(
                base.order_by(Document.updated_at.desc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        )
        .scalars()
        .all()
    )
    items = [await _doc_item(db, d) for d in rows]
    return PaginatedResponse(items=items, pagination=build_pagination(page, page_size, int(total)))


async def create_upload_intent(
    db: AsyncSession, *, ctx: TenantContext, payload: UploadIntentRequest
) -> UploadIntentResponse:
    _validate_upload_policy(ctx.organization, payload.mime_type, payload.file_size_bytes)

    if payload.contract_id:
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
            raise NotFoundError("Target contract not found in this organization.")

    doc = Document(
        organization_id=ctx.organization_id,
        contract_id=payload.contract_id,
        title=payload.title.strip(),
        document_type=payload.document_type,
        classification=payload.classification,
        current_version_number=0,
        created_by_user_id=ctx.user_id,
    )
    db.add(doc)
    await db.flush()

    storage_key = _build_storage_key(ctx.organization_id, doc.id, 1, payload.filename)
    ver = DocumentVersion(
        organization_id=ctx.organization_id,
        document_id=doc.id,
        version_number=1,
        original_filename=payload.filename.strip(),
        mime_type=payload.mime_type,
        file_size_bytes=payload.file_size_bytes,
        storage_bucket=settings.s3_bucket_name,
        storage_key=storage_key,
        sha256_checksum=payload.sha256_checksum.lower(),
        upload_status="pending_upload",
        processing_status="pending",
        source_type="upload",
        uploaded_by_user_id=ctx.user_id,
    )
    db.add(ver)
    await db.commit()

    upload_url = await asyncio.to_thread(_generate_presigned_put, storage_key, payload.mime_type)
    return UploadIntentResponse(
        document_id=doc.id,
        version_id=ver.id,
        version_number=1,
        upload_url=upload_url,
        storage_key=storage_key,
        headers={"Content-Type": payload.mime_type},
    )


async def create_new_version_upload_intent(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    document_id: UUID,
    payload: NewVersionUploadIntentRequest,
) -> UploadIntentResponse:
    doc = await _get_document_model(
        db, ctx=ctx, document_id=document_id, permission_code="documents:document:write"
    )
    _validate_upload_policy(ctx.organization, payload.mime_type, payload.file_size_bytes)

    max_ver = (
        await db.execute(
            select(func.coalesce(func.max(DocumentVersion.version_number), 0)).where(
                DocumentVersion.organization_id == ctx.organization_id,
                DocumentVersion.document_id == doc.id,
            )
        )
    ).scalar_one()
    next_num = int(max_ver) + 1
    storage_key = _build_storage_key(ctx.organization_id, doc.id, next_num, payload.filename)

    ver = DocumentVersion(
        organization_id=ctx.organization_id,
        document_id=doc.id,
        version_number=next_num,
        original_filename=payload.filename.strip(),
        mime_type=payload.mime_type,
        file_size_bytes=payload.file_size_bytes,
        storage_bucket=settings.s3_bucket_name,
        storage_key=storage_key,
        sha256_checksum=payload.sha256_checksum.lower(),
        upload_status="pending_upload",
        processing_status="pending",
        source_type="upload",
        uploaded_by_user_id=ctx.user_id,
    )
    db.add(ver)
    await db.commit()

    upload_url = await asyncio.to_thread(_generate_presigned_put, storage_key, payload.mime_type)
    return UploadIntentResponse(
        document_id=doc.id,
        version_id=ver.id,
        version_number=next_num,
        upload_url=upload_url,
        storage_key=storage_key,
        headers={"Content-Type": payload.mime_type},
    )


async def _get_document_model(
    db: AsyncSession, *, ctx: TenantContext, document_id: UUID, permission_code: str
) -> Document:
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
        permission_code=permission_code,
        resource_type="document",
        resource_id=doc.id,
    )
    return doc


def _read_s3_object(bucket: str, key: str) -> bytes:
    client = get_s3_client(public=False)
    obj = client.get_object(Bucket=bucket, Key=key)
    return obj["Body"].read()


def _write_s3_object(bucket: str, key: str, data: bytes, mime_type: str) -> None:
    ensure_bucket_exists()
    client = get_s3_client(public=False)
    client.put_object(Bucket=bucket, Key=key, Body=data, ContentType=mime_type)


async def finalize_version_upload(
    db: AsyncSession, *, ctx: TenantContext, document_id: UUID, version_id: UUID
) -> DocumentVersionItem:
    doc = await _get_document_model(
        db, ctx=ctx, document_id=document_id, permission_code="documents:document:write"
    )
    ver = (
        await db.execute(
            select(DocumentVersion).where(
                DocumentVersion.id == version_id,
                DocumentVersion.document_id == doc.id,
                DocumentVersion.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not ver:
        raise NotFoundError("Document version not found.")

    try:
        raw_bytes = await asyncio.to_thread(_read_s3_object, ver.storage_bucket, ver.storage_key)
    except Exception as exc:
        ver.upload_status = "failed"
        await db.commit()
        raise AppError(
            "Uploaded object could not be read from object storage.",
            code="STORAGE_OBJECT_MISSING",
            status_code=400,
        ) from exc

    actual_sha = compute_sha256(raw_bytes)
    if actual_sha != ver.sha256_checksum:
        ver.upload_status = "failed"
        await db.commit()
        raise AppError(
            "SHA-256 checksum mismatch for uploaded document.",
            code="CHECKSUM_MISMATCH",
            status_code=400,
        )

    ver.upload_status = "uploaded"
    ver.file_size_bytes = len(raw_bytes)

    try:
        text_content, page_count, ocr_applied = await asyncio.to_thread(
            extract_text_and_pages, raw_bytes, ver.mime_type, ver.original_filename
        )
        ver.extracted_text = text_content
        ver.page_count = page_count
        ver.ocr_applied = ocr_applied
        ver.processing_status = "completed"
    except Exception:
        ver.processing_status = "failed"

    doc.current_version_id = ver.id
    doc.current_version_number = ver.version_number
    ctx.organization.storage_used_bytes += ver.file_size_bytes

    if doc.contract_id:
        contract = await db.get(Contract, doc.contract_id)
        if contract and contract.primary_document_id is None:
            contract.primary_document_id = doc.id

    await db.flush()
    if ver.extracted_text:
        await db.execute(
            update(DocumentVersion)
            .where(DocumentVersion.id == ver.id)
            .values(search_vector=func.to_tsvector("english", ver.extracted_text))
        )

    try:
        from app.modules.ai.version_summary import generate_version_summary

        await generate_version_summary(
            db, organization_id=ctx.organization_id, version=ver, force=True
        )
    except Exception:
        ver.ai_summary_status = "failed"

    await record_audit_log(
        db,
        action="document.version.finalized",
        resource_type="document",
        resource_id=doc.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        after_state={"version_number": ver.version_number, "sha256": ver.sha256_checksum},
    )
    await db.commit()
    await db.refresh(ver)
    try:
        from app.modules.documents.pdf_render import enqueue_version_pdf_render
        from app.modules.documents.stamp_builder import is_office_convertible

        if is_office_convertible(ver.mime_type, ver.original_filename):
            enqueue_version_pdf_render(ver.id)
    except Exception:
        pass
    return _version_item(ver)


async def create_system_document(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    title: str,
    filename: str,
    mime_type: str,
    data: bytes,
    document_type: str = "contract_draft",
    contract_id: UUID | None = None,
    source_type: str = "template_gen",
    existing_document_id: UUID | None = None,
) -> tuple[Document, DocumentVersion]:
    """Create a document + version directly from server-generated bytes."""
    _validate_upload_policy(ctx.organization, mime_type, len(data))

    if existing_document_id:
        doc = await _get_document_model(
            db,
            ctx=ctx,
            document_id=existing_document_id,
            permission_code="documents:document:write",
        )
        max_ver = (
            await db.execute(
                select(func.coalesce(func.max(DocumentVersion.version_number), 0)).where(
                    DocumentVersion.organization_id == ctx.organization_id,
                    DocumentVersion.document_id == doc.id,
                )
            )
        ).scalar_one()
        ver_num = int(max_ver) + 1
    else:
        doc = Document(
            organization_id=ctx.organization_id,
            contract_id=contract_id,
            title=title.strip(),
            document_type=document_type,
            classification="internal",
            current_version_number=0,
            created_by_user_id=ctx.user_id,
        )
        db.add(doc)
        await db.flush()
        ver_num = 1

    storage_key = _build_storage_key(ctx.organization_id, doc.id, ver_num, filename)
    await asyncio.to_thread(_write_s3_object, settings.s3_bucket_name, storage_key, data, mime_type)

    text_content, page_count, ocr_applied = await asyncio.to_thread(
        extract_text_and_pages, data, mime_type, filename
    )

    ver = DocumentVersion(
        organization_id=ctx.organization_id,
        document_id=doc.id,
        version_number=ver_num,
        original_filename=filename,
        mime_type=mime_type,
        file_size_bytes=len(data),
        storage_bucket=settings.s3_bucket_name,
        storage_key=storage_key,
        sha256_checksum=compute_sha256(data),
        upload_status="uploaded",
        processing_status="completed",
        ocr_applied=ocr_applied,
        page_count=page_count,
        extracted_text=text_content,
        source_type=source_type,
        uploaded_by_user_id=ctx.user_id,
    )
    db.add(ver)
    await db.flush()

    doc.current_version_id = ver.id
    doc.current_version_number = ver_num
    ctx.organization.storage_used_bytes += len(data)

    if contract_id:
        contract = await db.get(Contract, contract_id)
        if contract and contract.primary_document_id is None:
            contract.primary_document_id = doc.id

    if text_content:
        await db.execute(
            update(DocumentVersion)
            .where(DocumentVersion.id == ver.id)
            .values(search_vector=func.to_tsvector("english", text_content))
        )

    await db.flush()
    return doc, ver


async def get_document(db: AsyncSession, *, ctx: TenantContext, document_id: UUID) -> DocumentItem:
    doc = await _get_document_model(
        db, ctx=ctx, document_id=document_id, permission_code="documents:document:read"
    )
    return await _doc_item(db, doc)


async def update_document(
    db: AsyncSession, *, ctx: TenantContext, document_id: UUID, payload: DocumentUpdateRequest
) -> DocumentItem:
    doc = await _get_document_model(
        db, ctx=ctx, document_id=document_id, permission_code="documents:document:write"
    )
    if payload.title is not None:
        doc.title = payload.title.strip()
    if payload.document_type is not None:
        doc.document_type = payload.document_type
    if payload.classification is not None:
        doc.classification = payload.classification
    if payload.contract_id is not None:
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
            raise NotFoundError("Target contract not found.")
        doc.contract_id = contract.id
    await db.commit()
    await db.refresh(doc)
    return await _doc_item(db, doc)


async def delete_document(db: AsyncSession, *, ctx: TenantContext, document_id: UUID) -> None:
    doc = await _get_document_model(
        db, ctx=ctx, document_id=document_id, permission_code="documents:document:delete"
    )
    doc.deleted_at = datetime.now(UTC)
    await record_audit_log(
        db,
        action="document.deleted",
        resource_type="document",
        resource_id=doc.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
    )
    await db.commit()


async def list_versions(
    db: AsyncSession, *, ctx: TenantContext, document_id: UUID
) -> list[DocumentVersionItem]:
    await _get_document_model(
        db, ctx=ctx, document_id=document_id, permission_code="documents:document:read"
    )
    rows = (
        (
            await db.execute(
                select(DocumentVersion)
                .where(
                    DocumentVersion.organization_id == ctx.organization_id,
                    DocumentVersion.document_id == document_id,
                )
                .order_by(DocumentVersion.version_number.desc())
            )
        )
        .scalars()
        .all()
    )
    return [_version_item(v) for v in rows]


async def get_download_url(
    db: AsyncSession, *, ctx: TenantContext, document_id: UUID, version_id: UUID
) -> DownloadUrlResponse:
    await _get_document_model(
        db, ctx=ctx, document_id=document_id, permission_code="documents:document:download"
    )
    ver = (
        await db.execute(
            select(DocumentVersion).where(
                DocumentVersion.id == version_id,
                DocumentVersion.document_id == document_id,
                DocumentVersion.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not ver or ver.upload_status != "uploaded":
        raise NotFoundError("Document version not found or upload incomplete.")

    url = await asyncio.to_thread(
        _generate_presigned_get, ver.storage_key, ver.original_filename, ver.mime_type
    )
    await record_audit_log(
        db,
        action="document.version.downloaded",
        resource_type="document",
        resource_id=document_id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        metadata={"version_number": ver.version_number},
    )
    await db.commit()
    return DownloadUrlResponse(
        download_url=url,
        filename=ver.original_filename,
        mime_type=ver.mime_type,
        expires_in_seconds=300,
    )


async def get_preview_pdf_url(
    db: AsyncSession, *, ctx: TenantContext, document_id: UUID, version_id: UUID
) -> PreviewPdfUrlResponse:
    """Return a presigned URL for the canonical rendered PDF of a document version."""
    from pathlib import Path

    from app.modules.documents.pdf_render import ensure_version_rendered_pdf

    await _get_document_model(
        db, ctx=ctx, document_id=document_id, permission_code="documents:document:read"
    )
    ver = (
        await db.execute(
            select(DocumentVersion).where(
                DocumentVersion.id == version_id,
                DocumentVersion.document_id == document_id,
                DocumentVersion.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not ver or ver.upload_status != "uploaded":
        raise NotFoundError("Document version not found or upload incomplete.")

    pdf_bytes = await ensure_version_rendered_pdf(db, ver, force=False)
    await db.commit()
    if pdf_bytes is None:
        raise AppError(
            "PDF preview is not available for this file type.",
            code="PREVIEW_NOT_PDF_CONVERTIBLE",
            status_code=422,
        )

    target_key = ver.rendered_pdf_key if ver.rendered_pdf_status == "ready" else ver.storage_key
    stem = Path(ver.original_filename or "document").stem or "document"
    pdf_filename = f"{stem}.pdf"
    url = await asyncio.to_thread(
        _generate_presigned_get, target_key, pdf_filename, "application/pdf"
    )
    return PreviewPdfUrlResponse(
        download_url=url,
        filename=pdf_filename,
        mime_type="application/pdf",
        page_count=ver.rendered_pdf_page_count or ver.page_count,
        status=ver.rendered_pdf_status,
        expires_in_seconds=300,
    )


async def restore_version(
    db: AsyncSession, *, ctx: TenantContext, document_id: UUID, version_id: UUID
) -> DocumentVersionItem:
    doc = await _get_document_model(
        db, ctx=ctx, document_id=document_id, permission_code="documents:document:write"
    )
    src = (
        await db.execute(
            select(DocumentVersion).where(
                DocumentVersion.id == version_id,
                DocumentVersion.document_id == doc.id,
                DocumentVersion.organization_id == ctx.organization_id,
                DocumentVersion.upload_status == "uploaded",
            )
        )
    ).scalar_one_or_none()
    if not src:
        raise NotFoundError("Source document version not found.")

    raw_bytes = await asyncio.to_thread(_read_s3_object, src.storage_bucket, src.storage_key)
    max_ver = (
        await db.execute(
            select(func.coalesce(func.max(DocumentVersion.version_number), 0)).where(
                DocumentVersion.organization_id == ctx.organization_id,
                DocumentVersion.document_id == doc.id,
            )
        )
    ).scalar_one()
    next_num = int(max_ver) + 1
    new_key = _build_storage_key(ctx.organization_id, doc.id, next_num, src.original_filename)
    await asyncio.to_thread(
        _write_s3_object, settings.s3_bucket_name, new_key, raw_bytes, src.mime_type
    )

    restored = DocumentVersion(
        organization_id=ctx.organization_id,
        document_id=doc.id,
        version_number=next_num,
        original_filename=src.original_filename,
        mime_type=src.mime_type,
        file_size_bytes=src.file_size_bytes,
        storage_bucket=settings.s3_bucket_name,
        storage_key=new_key,
        sha256_checksum=src.sha256_checksum,
        upload_status="uploaded",
        processing_status=src.processing_status,
        ocr_applied=src.ocr_applied,
        page_count=src.page_count,
        extracted_text=src.extracted_text,
        source_type="restore",
        version_description=f"Restored from version {src.version_number}",
        restored_from_version_id=src.id,
        uploaded_by_user_id=ctx.user_id,
    )
    db.add(restored)
    await db.flush()

    doc.current_version_id = restored.id
    doc.current_version_number = next_num
    ctx.organization.storage_used_bytes += src.file_size_bytes

    await record_audit_log(
        db,
        action="document.version.restored",
        resource_type="document",
        resource_id=doc.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        after_state={"restored_from_version": src.version_number, "new_version": next_num},
    )
    await db.commit()
    await db.refresh(restored)
    try:
        from app.modules.documents.pdf_render import enqueue_version_pdf_render
        from app.modules.documents.stamp_builder import is_office_convertible

        if is_office_convertible(restored.mime_type, restored.original_filename):
            enqueue_version_pdf_render(restored.id)
    except Exception:
        pass
    return _version_item(restored)


async def compare_versions(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    document_id: UUID,
    from_version: int,
    to_version: int,
) -> DocumentCompareResponse:
    from pathlib import Path

    from app.modules.documents.pdf_render import ensure_version_rendered_pdf

    await _get_document_model(
        db, ctx=ctx, document_id=document_id, permission_code="documents:document:read"
    )
    rows = (
        (
            await db.execute(
                select(DocumentVersion).where(
                    DocumentVersion.organization_id == ctx.organization_id,
                    DocumentVersion.document_id == document_id,
                    DocumentVersion.version_number.in_([from_version, to_version]),
                )
            )
        )
        .scalars()
        .all()
    )
    by_num = {v.version_number: v for v in rows}
    if from_version not in by_num or to_version not in by_num:
        raise NotFoundError("One or both document versions were not found.")

    from_ver = by_num[from_version]
    to_ver = by_num[to_version]

    warnings: list[str] = []
    errors: list[ComparisonEngineError] = []

    if from_ver.upload_status != "uploaded":
        errors.append(
            ComparisonEngineError(
                engine="visual",
                code="VERSION_NOT_UPLOADED",
                message=f"Version v{from_ver.version_number} upload is incomplete.",
                version_number=from_ver.version_number,
                recoverable=False,
            )
        )
    if to_ver.upload_status != "uploaded":
        errors.append(
            ComparisonEngineError(
                engine="visual",
                code="VERSION_NOT_UPLOADED",
                message=f"Version v{to_ver.version_number} upload is incomplete.",
                version_number=to_ver.version_number,
                recoverable=False,
            )
        )

    # 1. Word/line/paragraph text diff (never silently swallowed)
    text_status = "completed"
    text_res: dict = {
        "added_lines": 0,
        "removed_lines": 0,
        "added_words": 0,
        "removed_words": 0,
        "changed_paragraphs": 0,
        "hunks": [],
        "truncated": False,
        "warnings": [],
    }
    try:
        from_text = from_ver.extracted_text
        to_text = to_ver.extracted_text
        if from_text is None or to_text is None:
            warnings.append(
                "One or both versions have no extracted text yet; text diff may be incomplete."
            )
            text_status = "partial"
        text_res = build_rich_text_diff_detailed(from_text or "", to_text or "")
        warnings.extend(text_res.get("warnings") or [])
        if text_res.get("truncated"):
            text_status = "partial"
    except Exception:
        logger.exception(
            "Text comparison failed for document %s (v%s vs v%s)",
            document_id,
            from_version,
            to_version,
        )
        text_status = "failed"
        errors.append(
            ComparisonEngineError(
                engine="text",
                code="TEXT_DIFF_FAILED",
                message="Text comparison could not be completed for these versions.",
                recoverable=True,
            )
        )

    # 2. Effective OOXML formatting, table, structure, tracked changes & media diff
    formatting_status = "unavailable"
    formatting_truncated = False
    format_changes_raw: list[dict] = []
    asset_changes: list[str] = []
    structure_changes: list[str] = []
    tracked_changes: list[str] = []

    from_is_docx = (
        from_ver.mime_type
        == "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        or (from_ver.original_filename or "").lower().endswith(".docx")
    )
    to_is_docx = (
        to_ver.mime_type
        == "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        or (to_ver.original_filename or "").lower().endswith(".docx")
    )
    if from_is_docx and to_is_docx:
        if from_ver.upload_status != "uploaded" or to_ver.upload_status != "uploaded":
            formatting_status = "unavailable"
            warnings.append("Formatting comparison skipped because one version is not uploaded.")
        else:
            try:
                from_bytes, to_bytes = await asyncio.gather(
                    asyncio.to_thread(
                        _read_s3_object, from_ver.storage_bucket, from_ver.storage_key
                    ),
                    asyncio.to_thread(
                        _read_s3_object, to_ver.storage_bucket, to_ver.storage_key
                    ),
                )
                fmt_res = await asyncio.to_thread(
                    diff_docx_formatting_detailed, from_bytes, to_bytes
                )
                format_changes_raw = fmt_res["format_changes"]
                asset_changes = fmt_res["asset_changes"]
                structure_changes = fmt_res["structure_changes"]
                tracked_changes = fmt_res["tracked_changes"]
                formatting_truncated = bool(fmt_res.get("truncated"))
                warnings.extend(fmt_res.get("warnings") or [])
                formatting_status = "partial" if formatting_truncated else "completed"
            except DocxParseError as exc:
                logger.warning(
                    "DOCX formatting parse failed for document %s (v%s vs v%s): %s",
                    document_id,
                    from_version,
                    to_version,
                    exc,
                )
                formatting_status = "failed"
                errors.append(
                    ComparisonEngineError(
                        engine="formatting",
                        code="DOCX_PARSE_FAILED",
                        message=str(exc),
                        recoverable=False,
                    )
                )
            except Exception:
                logger.exception(
                    "DOCX formatting comparison failed for document %s (v%s vs v%s)",
                    document_id,
                    from_version,
                    to_version,
                )
                formatting_status = "failed"
                errors.append(
                    ComparisonEngineError(
                        engine="formatting",
                        code="FORMATTING_DIFF_FAILED",
                        message="Formatting comparison failed due to an internal error. Text and visual comparisons remain available.",
                        recoverable=True,
                    )
                )
    else:
        formatting_status = "unavailable"
        warnings.append(
            "OOXML formatting comparison is available only when both versions are DOCX files."
        )

    # 3. Canonical rendered PDF presigned URLs for pixel-accurate visual compare
    from_pdf_url: str | None = None
    to_pdf_url: str | None = None
    visual_failed = False
    visual_unavailable = False
    db_dirty = False

    for label, ver in (("from", from_ver), ("to", to_ver)):
        if ver.upload_status != "uploaded":
            visual_unavailable = True
            continue
        try:
            pdf_bytes = await ensure_version_rendered_pdf(db, ver, force=False)
            if pdf_bytes is None:
                visual_unavailable = True
                warnings.append(
                    f"Visual PDF preview is not supported for version v{ver.version_number} ({ver.original_filename or ver.mime_type})."
                )
                continue
            db_dirty = True
            target_key = (
                ver.rendered_pdf_key if ver.rendered_pdf_status == "ready" else ver.storage_key
            )
            stem = Path(ver.original_filename or "document").stem or "document"
            pdf_url = await asyncio.to_thread(
                _generate_presigned_get, target_key, f"{stem}.pdf", "application/pdf"
            )
            if label == "from":
                from_pdf_url = pdf_url
            else:
                to_pdf_url = pdf_url
        except AppError as exc:
            logger.warning(
                "PDF render failed for document %s v%s: %s",
                document_id,
                ver.version_number,
                exc.message,
            )
            visual_failed = True
            db_dirty = True
            errors.append(
                ComparisonEngineError(
                    engine="visual",
                    code=exc.code or "PDF_RENDER_FAILED",
                    message=f"Could not render PDF for v{ver.version_number}: {exc.message}",
                    version_number=ver.version_number,
                    recoverable=True,
                )
            )
        except Exception:
            logger.exception(
                "Unexpected PDF render error for document %s v%s",
                document_id,
                ver.version_number,
            )
            visual_failed = True
            db_dirty = True
            errors.append(
                ComparisonEngineError(
                    engine="visual",
                    code="PDF_RENDER_FAILED",
                    message=f"Could not render PDF for v{ver.version_number}. Try retrying visual compare.",
                    version_number=ver.version_number,
                    recoverable=True,
                )
            )

    if db_dirty:
        await db.commit()

    if from_pdf_url and to_pdf_url:
        visual_status = "completed"
        max_pages = max(
            from_ver.rendered_pdf_page_count or from_ver.page_count or 0,
            to_ver.rendered_pdf_page_count or to_ver.page_count or 0,
        )
        if max_pages > MAX_COMPARE_PDF_PAGES_WARNING:
            warnings.append(
                f"Large document ({max_pages} pages): visual scan runs progressively in the background."
            )
            visual_status = "partial"
    elif visual_failed:
        visual_status = "failed"
    elif visual_unavailable:
        visual_status = "unavailable"
    else:
        visual_status = "failed"

    statuses = {text_status, formatting_status, visual_status}
    if statuses == {"failed"}:
        overall_status = "failed"
    elif "failed" in statuses or "partial" in statuses:
        overall_status = "partial"
    elif "completed" in statuses:
        overall_status = "completed"
    else:
        overall_status = "unavailable"

    total_format_count = (
        len(format_changes_raw)
        + len(asset_changes)
        + len(structure_changes)
        + len(tracked_changes)
    )

    return DocumentCompareResponse(
        document_id=document_id,
        from_version=from_version,
        to_version=to_version,
        from_version_id=from_ver.id,
        to_version_id=to_ver.id,
        from_filename=from_ver.original_filename,
        to_filename=to_ver.original_filename,
        from_mime_type=from_ver.mime_type,
        to_mime_type=to_ver.mime_type,
        from_pdf_url=from_pdf_url,
        to_pdf_url=to_pdf_url,
        from_page_count=from_ver.rendered_pdf_page_count or from_ver.page_count,
        to_page_count=to_ver.rendered_pdf_page_count or to_ver.page_count,
        text_status=text_status,
        formatting_status=formatting_status,
        visual_status=visual_status,
        overall_status=overall_status,
        warnings=warnings,
        errors=errors,
        additions=text_res["added_lines"],
        deletions=text_res["removed_lines"],
        added_lines=text_res["added_lines"],
        removed_lines=text_res["removed_lines"],
        added_words=text_res["added_words"],
        removed_words=text_res["removed_words"],
        changed_paragraphs=text_res["changed_paragraphs"],
        format_changes_count=total_format_count,
        text_truncated=bool(text_res.get("truncated")),
        formatting_truncated=formatting_truncated,
        hunks=[
            DiffHunk(
                op=h["op"],
                from_lines=h["from_lines"],
                to_lines=h["to_lines"],
                word_diffs=[
                    [WordDiffToken(**tok) for tok in line_toks]
                    for line_toks in h.get("word_diffs", [])
                ],
                from_start_line=h.get("from_start_line"),
                to_start_line=h.get("to_start_line"),
            )
            for h in text_res["hunks"]
        ],
        format_changes=[
            FormatChangeFinding(
                scope=f["scope"],
                kind=f["kind"],
                snippet=f["snippet"],
                changes=[FormatChangeDetail(**c) for c in f["changes"]],
            )
            for f in format_changes_raw
        ],
        structure_changes=structure_changes,
        tracked_changes=tracked_changes,
        asset_changes=asset_changes,
    )


async def list_comments(
    db: AsyncSession, *, ctx: TenantContext, document_id: UUID, version_id: UUID
) -> list[DocumentCommentItem]:
    await _get_document_model(
        db, ctx=ctx, document_id=document_id, permission_code="documents:document:read"
    )
    rows = (
        (
            await db.execute(
                select(DocumentComment)
                .where(
                    DocumentComment.organization_id == ctx.organization_id,
                    DocumentComment.document_id == document_id,
                    DocumentComment.document_version_id == version_id,
                )
                .order_by(DocumentComment.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    return [
        DocumentCommentItem(
            id=c.id,
            document_id=c.document_id,
            document_version_id=c.document_version_id,
            parent_comment_id=c.parent_comment_id,
            author_user_id=c.author_user_id,
            external_author_name=c.external_author_name,
            body=c.body,
            status=c.status,
            created_at=c.created_at,
        )
        for c in rows
    ]


async def create_comment(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    document_id: UUID,
    version_id: UUID,
    payload: DocumentCommentCreateRequest,
) -> DocumentCommentItem:
    await _get_document_model(
        db, ctx=ctx, document_id=document_id, permission_code="documents:document:read"
    )
    c = DocumentComment(
        organization_id=ctx.organization_id,
        document_id=document_id,
        document_version_id=version_id,
        parent_comment_id=payload.parent_comment_id,
        author_user_id=ctx.user_id,
        body=payload.body.strip(),
        mentions=[str(m) for m in payload.mentions],
    )
    db.add(c)
    await db.commit()
    return DocumentCommentItem(
        id=c.id,
        document_id=c.document_id,
        document_version_id=c.document_version_id,
        parent_comment_id=c.parent_comment_id,
        author_user_id=c.author_user_id,
        external_author_name=c.external_author_name,
        body=c.body,
        status=c.status,
        created_at=c.created_at,
    )


async def resolve_comment(
    db: AsyncSession, *, ctx: TenantContext, document_id: UUID, comment_id: UUID
) -> DocumentCommentItem:
    await _get_document_model(
        db, ctx=ctx, document_id=document_id, permission_code="documents:document:write"
    )
    c = (
        await db.execute(
            select(DocumentComment).where(
                DocumentComment.id == comment_id,
                DocumentComment.document_id == document_id,
                DocumentComment.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not c:
        raise NotFoundError("Comment not found.")
    c.status = "resolved"
    c.resolved_by_user_id = ctx.user_id
    c.resolved_at = datetime.now(UTC)
    await db.commit()
    return DocumentCommentItem(
        id=c.id,
        document_id=c.document_id,
        document_version_id=c.document_version_id,
        parent_comment_id=c.parent_comment_id,
        author_user_id=c.author_user_id,
        external_author_name=c.external_author_name,
        body=c.body,
        status=c.status,
        created_at=c.created_at,
    )


async def list_annotations(
    db: AsyncSession, *, ctx: TenantContext, document_id: UUID, version_id: UUID
) -> list[DocumentAnnotationItem]:
    await _get_document_model(
        db, ctx=ctx, document_id=document_id, permission_code="documents:document:read"
    )
    rows = (
        (
            await db.execute(
                select(DocumentAnnotation)
                .where(
                    DocumentAnnotation.organization_id == ctx.organization_id,
                    DocumentAnnotation.document_version_id == version_id,
                )
                .order_by(DocumentAnnotation.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    return [
        DocumentAnnotationItem(
            id=a.id,
            document_version_id=a.document_version_id,
            annotation_type=a.annotation_type,
            page_number=a.page_number,
            anchor_data=a.anchor_data or {},
            suggested_text=a.suggested_text,
            author_user_id=a.author_user_id,
            created_at=a.created_at,
        )
        for a in rows
    ]


async def create_annotation(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    document_id: UUID,
    version_id: UUID,
    payload: DocumentAnnotationCreateRequest,
) -> DocumentAnnotationItem:
    await _get_document_model(
        db, ctx=ctx, document_id=document_id, permission_code="documents:document:write"
    )
    a = DocumentAnnotation(
        organization_id=ctx.organization_id,
        document_version_id=version_id,
        annotation_type=payload.annotation_type,
        page_number=payload.page_number,
        anchor_data=payload.anchor_data,
        suggested_text=payload.suggested_text,
        comment_id=payload.comment_id,
        author_user_id=ctx.user_id,
    )
    db.add(a)
    await db.commit()
    return DocumentAnnotationItem(
        id=a.id,
        document_version_id=a.document_version_id,
        annotation_type=a.annotation_type,
        page_number=a.page_number,
        anchor_data=a.anchor_data or {},
        suggested_text=a.suggested_text,
        author_user_id=a.author_user_id,
        created_at=a.created_at,
    )


async def delete_annotation(
    db: AsyncSession, *, ctx: TenantContext, document_id: UUID, annotation_id: UUID
) -> None:
    await _get_document_model(
        db, ctx=ctx, document_id=document_id, permission_code="documents:document:write"
    )
    a = (
        await db.execute(
            select(DocumentAnnotation).where(
                DocumentAnnotation.id == annotation_id,
                DocumentAnnotation.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not a:
        raise NotFoundError("Annotation not found.")
    await db.delete(a)
    await db.commit()
