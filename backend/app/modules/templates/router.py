from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import TenantContext
from app.modules.documents.schemas import DocumentItem
from app.modules.rbac.deps import require_permission
from app.modules.templates import service as tmpl_service
from app.modules.templates.schemas import (
    ClauseCreateRequest,
    ClauseItem,
    ClauseUpdateRequest,
    ClauseVersionCreateRequest,
    ClauseVersionItem,
    TemplateCreateRequest,
    TemplateGenerateRequest,
    TemplateItem,
    TemplatePreviewRequest,
    TemplatePreviewResponse,
    TemplateUpdateRequest,
    TemplateVersionCreateRequest,
    TemplateVersionItem,
)

router = APIRouter(tags=["Templates & Clause Library"])


@router.get("/clauses", response_model=list[ClauseItem])
async def list_clauses(
    category: str | None = Query(default=None),
    ctx: TenantContext = Depends(require_permission("templates:template:read")),
    db: AsyncSession = Depends(get_db),
) -> list[ClauseItem]:
    return await tmpl_service.list_clauses(db, ctx=ctx, category=category)


@router.post("/clauses", response_model=ClauseItem, status_code=status.HTTP_201_CREATED)
async def create_clause(
    payload: ClauseCreateRequest,
    ctx: TenantContext = Depends(require_permission("templates:template:write")),
    db: AsyncSession = Depends(get_db),
) -> ClauseItem:
    return await tmpl_service.create_clause(db, ctx=ctx, payload=payload)


@router.get("/clauses/{clause_id}", response_model=ClauseItem)
async def get_clause(
    clause_id: UUID,
    ctx: TenantContext = Depends(require_permission("templates:template:read")),
    db: AsyncSession = Depends(get_db),
) -> ClauseItem:
    return await tmpl_service.get_clause(db, ctx=ctx, clause_id=clause_id)


@router.patch("/clauses/{clause_id}", response_model=ClauseItem)
async def update_clause(
    clause_id: UUID,
    payload: ClauseUpdateRequest,
    ctx: TenantContext = Depends(require_permission("templates:template:write")),
    db: AsyncSession = Depends(get_db),
) -> ClauseItem:
    return await tmpl_service.update_clause(db, ctx=ctx, clause_id=clause_id, payload=payload)


@router.post(
    "/clauses/{clause_id}/versions",
    response_model=ClauseVersionItem,
    status_code=status.HTTP_201_CREATED,
)
async def add_clause_version(
    clause_id: UUID,
    payload: ClauseVersionCreateRequest,
    ctx: TenantContext = Depends(require_permission("templates:template:write")),
    db: AsyncSession = Depends(get_db),
) -> ClauseVersionItem:
    return await tmpl_service.add_clause_version(db, ctx=ctx, clause_id=clause_id, payload=payload)


@router.get("/templates", response_model=list[TemplateItem])
async def list_templates(
    ctx: TenantContext = Depends(require_permission("templates:template:read")),
    db: AsyncSession = Depends(get_db),
) -> list[TemplateItem]:
    return await tmpl_service.list_templates(db, ctx=ctx)


@router.post("/templates", response_model=TemplateItem, status_code=status.HTTP_201_CREATED)
async def create_template(
    payload: TemplateCreateRequest,
    ctx: TenantContext = Depends(require_permission("templates:template:write")),
    db: AsyncSession = Depends(get_db),
) -> TemplateItem:
    return await tmpl_service.create_template(db, ctx=ctx, payload=payload)


@router.get("/templates/{template_id}", response_model=TemplateItem)
async def get_template(
    template_id: UUID,
    ctx: TenantContext = Depends(require_permission("templates:template:read")),
    db: AsyncSession = Depends(get_db),
) -> TemplateItem:
    return await tmpl_service.get_template(db, ctx=ctx, template_id=template_id)


@router.patch("/templates/{template_id}", response_model=TemplateItem)
async def update_template(
    template_id: UUID,
    payload: TemplateUpdateRequest,
    ctx: TenantContext = Depends(require_permission("templates:template:write")),
    db: AsyncSession = Depends(get_db),
) -> TemplateItem:
    return await tmpl_service.update_template(db, ctx=ctx, template_id=template_id, payload=payload)


@router.post(
    "/templates/{template_id}/versions",
    response_model=TemplateVersionItem,
    status_code=status.HTTP_201_CREATED,
)
async def add_template_version(
    template_id: UUID,
    payload: TemplateVersionCreateRequest,
    ctx: TenantContext = Depends(require_permission("templates:template:write")),
    db: AsyncSession = Depends(get_db),
) -> TemplateVersionItem:
    return await tmpl_service.add_template_version(
        db, ctx=ctx, template_id=template_id, payload=payload
    )


@router.post("/templates/{template_id}/preview", response_model=TemplatePreviewResponse)
async def preview_template(
    template_id: UUID,
    payload: TemplatePreviewRequest,
    ctx: TenantContext = Depends(require_permission("templates:template:read")),
    db: AsyncSession = Depends(get_db),
) -> TemplatePreviewResponse:
    return await tmpl_service.preview_template(
        db, ctx=ctx, template_id=template_id, payload=payload
    )


@router.post(
    "/templates/{template_id}/generate",
    response_model=DocumentItem,
    status_code=status.HTTP_201_CREATED,
)
async def generate_document(
    template_id: UUID,
    payload: TemplateGenerateRequest,
    ctx: TenantContext = Depends(require_permission("templates:template:write")),
    db: AsyncSession = Depends(get_db),
) -> DocumentItem:
    return await tmpl_service.generate_document_from_template(
        db, ctx=ctx, template_id=template_id, payload=payload
    )
