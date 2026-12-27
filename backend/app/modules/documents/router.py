from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import TenantContext
from app.core.exceptions import NotFoundError
from app.core.pagination import PaginatedResponse
from app.modules.counterparties import service as cp_service
from app.modules.documents import service as doc_service
from app.modules.documents.models import CounterpartyDocument, Document
from app.modules.documents.schemas import (
    CounterpartyDocumentLinkRequest,
    DocumentAnnotationCreateRequest,
    DocumentAnnotationItem,
    DocumentCommentCreateRequest,
    DocumentCommentItem,
    DocumentCompareResponse,
    DocumentItem,
    DocumentUpdateRequest,
    DocumentVersionItem,
    DownloadUrlResponse,
    NewVersionUploadIntentRequest,
    PreviewPdfUrlResponse,
    UploadIntentRequest,
    UploadIntentResponse,
)
from app.modules.rbac.deps import require_permission

router = APIRouter(tags=["Documents & Processing"])


@router.get("/documents", response_model=PaginatedResponse[DocumentItem])
async def list_documents(
    q: str | None = Query(default=None),
    contract_id: UUID | None = Query(default=None),
    document_type: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    ctx: TenantContext = Depends(require_permission("documents:document:read")),
    db: AsyncSession = Depends(get_db),
) -> PaginatedResponse[DocumentItem]:
    from app.core.exceptions import AuthorizationError
    from app.modules.contracts import service as contract_service

    if contract_id is not None:
        # Enforce participant scoping on the parent contract before listing its docs.
        await contract_service._get_contract_model(
            db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:read"
        )
    elif not await contract_service._is_drafter_user(db, ctx):
        raise AuthorizationError(
            "You do not have permission to browse the document repository.",
            code="DOCUMENT_REPOSITORY_DENIED",
        )
    return await doc_service.list_documents(
        db,
        ctx=ctx,
        q=q,
        contract_id=contract_id,
        document_type=document_type,
        page=page,
        page_size=page_size,
    )


@router.post(
    "/documents/upload-intent",
    response_model=UploadIntentResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_upload_intent(
    payload: UploadIntentRequest,
    ctx: TenantContext = Depends(require_permission("documents:document:write")),
    db: AsyncSession = Depends(get_db),
) -> UploadIntentResponse:
    return await doc_service.create_upload_intent(db, ctx=ctx, payload=payload)


@router.post(
    "/documents/{document_id}/versions/upload-intent",
    response_model=UploadIntentResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_new_version_upload_intent(
    document_id: UUID,
    payload: NewVersionUploadIntentRequest,
    ctx: TenantContext = Depends(require_permission("documents:document:write")),
    db: AsyncSession = Depends(get_db),
) -> UploadIntentResponse:
    return await doc_service.create_new_version_upload_intent(
        db, ctx=ctx, document_id=document_id, payload=payload
    )


@router.post(
    "/documents/{document_id}/versions/{version_id}/finalize",
    response_model=DocumentVersionItem,
)
async def finalize_version(
    document_id: UUID,
    version_id: UUID,
    ctx: TenantContext = Depends(require_permission("documents:document:write")),
    db: AsyncSession = Depends(get_db),
) -> DocumentVersionItem:
    return await doc_service.finalize_version_upload(
        db, ctx=ctx, document_id=document_id, version_id=version_id
    )


@router.get("/documents/{document_id}", response_model=DocumentItem)
async def get_document(
    document_id: UUID,
    ctx: TenantContext = Depends(require_permission("documents:document:read")),
    db: AsyncSession = Depends(get_db),
) -> DocumentItem:
    return await doc_service.get_document(db, ctx=ctx, document_id=document_id)


@router.patch("/documents/{document_id}", response_model=DocumentItem)
async def update_document(
    document_id: UUID,
    payload: DocumentUpdateRequest,
    ctx: TenantContext = Depends(require_permission("documents:document:write")),
    db: AsyncSession = Depends(get_db),
) -> DocumentItem:
    return await doc_service.update_document(db, ctx=ctx, document_id=document_id, payload=payload)


@router.delete("/documents/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_document(
    document_id: UUID,
    ctx: TenantContext = Depends(require_permission("documents:document:delete")),
    db: AsyncSession = Depends(get_db),
) -> None:
    await doc_service.delete_document(db, ctx=ctx, document_id=document_id)


@router.get("/documents/{document_id}/versions", response_model=list[DocumentVersionItem])
async def list_versions(
    document_id: UUID,
    ctx: TenantContext = Depends(require_permission("documents:document:read")),
    db: AsyncSession = Depends(get_db),
) -> list[DocumentVersionItem]:
    return await doc_service.list_versions(db, ctx=ctx, document_id=document_id)


@router.get(
    "/documents/{document_id}/versions/{version_id}/download-url",
    response_model=DownloadUrlResponse,
)
async def get_download_url(
    document_id: UUID,
    version_id: UUID,
    ctx: TenantContext = Depends(require_permission("documents:document:download")),
    db: AsyncSession = Depends(get_db),
) -> DownloadUrlResponse:
    return await doc_service.get_download_url(
        db, ctx=ctx, document_id=document_id, version_id=version_id
    )


@router.get(
    "/documents/{document_id}/versions/{version_id}/preview-pdf-url",
    response_model=PreviewPdfUrlResponse,
)
async def get_preview_pdf_url(
    document_id: UUID,
    version_id: UUID,
    ctx: TenantContext = Depends(require_permission("documents:document:read")),
    db: AsyncSession = Depends(get_db),
) -> PreviewPdfUrlResponse:
    return await doc_service.get_preview_pdf_url(
        db, ctx=ctx, document_id=document_id, version_id=version_id
    )


@router.post(
    "/documents/{document_id}/versions/{version_id}/restore",
    response_model=DocumentVersionItem,
    status_code=status.HTTP_201_CREATED,
)
async def restore_version(
    document_id: UUID,
    version_id: UUID,
    ctx: TenantContext = Depends(require_permission("documents:document:write")),
    db: AsyncSession = Depends(get_db),
) -> DocumentVersionItem:
    return await doc_service.restore_version(
        db, ctx=ctx, document_id=document_id, version_id=version_id
    )


@router.patch(
    "/documents/{document_id}/versions/{version_id}/stage",
    response_model=DocumentVersionItem,
)
async def update_version_stage(
    document_id: UUID,
    version_id: UUID,
    draft_stage: str = Query(
        ..., pattern="^(internal_draft|shared_negotiation|negotiated|final_approved)$"
    ),
    ctx: TenantContext = Depends(require_permission("documents:document:write")),
    db: AsyncSession = Depends(get_db),
) -> DocumentVersionItem:
    from app.modules.audit.service import record_audit_log
    from app.modules.documents.models import DocumentVersion

    await doc_service._get_document_model(
        db, ctx=ctx, document_id=document_id, permission_code="documents:document:write"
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
    if not ver:
        raise NotFoundError("Document version not found.")
    ver.draft_stage = draft_stage
    await record_audit_log(
        db,
        action="document.version.stage_updated",
        resource_type="document",
        resource_id=document_id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        after_state={"version_number": ver.version_number, "draft_stage": draft_stage},
    )
    await db.commit()
    await db.refresh(ver)
    return doc_service._version_item(ver)


@router.post(
    "/documents/{document_id}/versions/{version_id}/summary",
    response_model=DocumentVersionItem,
)
async def generate_document_version_summary(
    document_id: UUID,
    version_id: UUID,
    force: bool = Query(default=True),
    ctx: TenantContext = Depends(require_permission("documents:document:read")),
    db: AsyncSession = Depends(get_db),
) -> DocumentVersionItem:
    from app.modules.ai.version_summary import generate_version_summary
    from app.modules.documents.models import DocumentVersion

    await doc_service._get_document_model(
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
    if not ver:
        raise NotFoundError("Document version not found.")
    await generate_version_summary(
        db, organization_id=ctx.organization_id, version=ver, force=force
    )
    await db.commit()
    await db.refresh(ver)
    return doc_service._version_item(ver)


@router.get("/documents/{document_id}/compare", response_model=DocumentCompareResponse)
async def compare_versions(
    document_id: UUID,
    from_version: int = Query(..., ge=1),
    to_version: int = Query(..., ge=1),
    ctx: TenantContext = Depends(require_permission("documents:document:read")),
    db: AsyncSession = Depends(get_db),
) -> DocumentCompareResponse:
    return await doc_service.compare_versions(
        db,
        ctx=ctx,
        document_id=document_id,
        from_version=from_version,
        to_version=to_version,
    )


@router.get(
    "/documents/{document_id}/versions/{version_id}/comments",
    response_model=list[DocumentCommentItem],
)
async def list_comments(
    document_id: UUID,
    version_id: UUID,
    ctx: TenantContext = Depends(require_permission("documents:document:read")),
    db: AsyncSession = Depends(get_db),
) -> list[DocumentCommentItem]:
    return await doc_service.list_comments(
        db, ctx=ctx, document_id=document_id, version_id=version_id
    )


@router.post(
    "/documents/{document_id}/versions/{version_id}/comments",
    response_model=DocumentCommentItem,
    status_code=status.HTTP_201_CREATED,
)
async def create_comment(
    document_id: UUID,
    version_id: UUID,
    payload: DocumentCommentCreateRequest,
    ctx: TenantContext = Depends(require_permission("collaboration:comment:write")),
    db: AsyncSession = Depends(get_db),
) -> DocumentCommentItem:
    return await doc_service.create_comment(
        db, ctx=ctx, document_id=document_id, version_id=version_id, payload=payload
    )


@router.patch(
    "/documents/{document_id}/versions/{version_id}/comments/{comment_id}/resolve",
    response_model=DocumentCommentItem,
)
async def resolve_comment(
    document_id: UUID,
    version_id: UUID,
    comment_id: UUID,
    ctx: TenantContext = Depends(require_permission("documents:document:write")),
    db: AsyncSession = Depends(get_db),
) -> DocumentCommentItem:
    return await doc_service.resolve_comment(
        db, ctx=ctx, document_id=document_id, comment_id=comment_id
    )


@router.get(
    "/documents/{document_id}/versions/{version_id}/annotations",
    response_model=list[DocumentAnnotationItem],
)
async def list_annotations(
    document_id: UUID,
    version_id: UUID,
    ctx: TenantContext = Depends(require_permission("documents:document:read")),
    db: AsyncSession = Depends(get_db),
) -> list[DocumentAnnotationItem]:
    return await doc_service.list_annotations(
        db, ctx=ctx, document_id=document_id, version_id=version_id
    )


@router.post(
    "/documents/{document_id}/versions/{version_id}/annotations",
    response_model=DocumentAnnotationItem,
    status_code=status.HTTP_201_CREATED,
)
async def create_annotation(
    document_id: UUID,
    version_id: UUID,
    payload: DocumentAnnotationCreateRequest,
    ctx: TenantContext = Depends(require_permission("documents:document:write")),
    db: AsyncSession = Depends(get_db),
) -> DocumentAnnotationItem:
    return await doc_service.create_annotation(
        db, ctx=ctx, document_id=document_id, version_id=version_id, payload=payload
    )


@router.delete(
    "/documents/{document_id}/versions/{version_id}/annotations/{annotation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_annotation(
    document_id: UUID,
    version_id: UUID,
    annotation_id: UUID,
    ctx: TenantContext = Depends(require_permission("documents:document:write")),
    db: AsyncSession = Depends(get_db),
) -> None:
    await doc_service.delete_annotation(
        db, ctx=ctx, document_id=document_id, annotation_id=annotation_id
    )


# Counterparty KYC / Compliance Document links
@router.get("/counterparties/{counterparty_id}/documents")
async def list_counterparty_documents(
    counterparty_id: UUID,
    ctx: TenantContext = Depends(require_permission("counterparties:counterparty:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    await cp_service.get_counterparty(db, ctx=ctx, counterparty_id=counterparty_id)
    rows = (
        await db.execute(
            select(CounterpartyDocument, Document)
            .join(
                Document,
                (Document.id == CounterpartyDocument.document_id)
                & (Document.organization_id == CounterpartyDocument.organization_id),
            )
            .where(
                CounterpartyDocument.organization_id == ctx.organization_id,
                CounterpartyDocument.counterparty_id == counterparty_id,
                Document.deleted_at.is_(None),
            )
        )
    ).all()
    return [
        {
            "id": str(link.id),
            "document_id": str(doc.id),
            "title": doc.title,
            "document_category": link.document_category,
            "current_version_number": doc.current_version_number,
        }
        for link, doc in rows
    ]


@router.post("/counterparties/{counterparty_id}/documents", status_code=status.HTTP_201_CREATED)
async def link_counterparty_document(
    counterparty_id: UUID,
    payload: CounterpartyDocumentLinkRequest,
    ctx: TenantContext = Depends(require_permission("counterparties:counterparty:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    await cp_service.get_counterparty(db, ctx=ctx, counterparty_id=counterparty_id)
    await doc_service._get_document_model(
        db, ctx=ctx, document_id=payload.document_id, permission_code="documents:document:read"
    )
    link = CounterpartyDocument(
        organization_id=ctx.organization_id,
        counterparty_id=counterparty_id,
        document_id=payload.document_id,
        document_category=payload.document_category,
    )
    db.add(link)
    await db.commit()
    return {
        "id": str(link.id),
        "counterparty_id": str(counterparty_id),
        "document_id": str(payload.document_id),
        "document_category": link.document_category,
    }


@router.delete(
    "/counterparties/{counterparty_id}/documents/{doc_link_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def unlink_counterparty_document(
    counterparty_id: UUID,
    doc_link_id: UUID,
    ctx: TenantContext = Depends(require_permission("counterparties:counterparty:write")),
    db: AsyncSession = Depends(get_db),
) -> None:
    link = (
        await db.execute(
            select(CounterpartyDocument).where(
                CounterpartyDocument.id == doc_link_id,
                CounterpartyDocument.counterparty_id == counterparty_id,
                CounterpartyDocument.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not link:
        raise NotFoundError("Counterparty document link not found.")
    await db.delete(link)
    await db.commit()
