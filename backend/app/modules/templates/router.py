from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, Query, Response, UploadFile, status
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
    TemplateDuplicateCandidate,
    TemplateDuplicateCheckRequest,
    TemplateGenerateRequest,
    TemplateItem,
    TemplatePreviewFileRequest,
    TemplatePreviewRequest,
    TemplatePreviewResponse,
    TemplateUpdateRequest,
    TemplateVersionCreateRequest,
    TemplateVersionItem,
)
from app.modules.templates.seed import seed_sample_templates_for_org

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
    q: str | None = Query(default=None),
    category_id: UUID | None = Query(default=None),
    include_archived: bool = Query(default=False),
    ctx: TenantContext = Depends(require_permission("templates:template:read")),
    db: AsyncSession = Depends(get_db),
) -> list[TemplateItem]:
    return await tmpl_service.list_templates(
        db, ctx=ctx, q=q, category_id=category_id, include_archived=include_archived
    )


@router.post("/templates/check-duplicates", response_model=list[TemplateDuplicateCandidate])
async def check_template_duplicates(
    payload: TemplateDuplicateCheckRequest,
    ctx: TenantContext = Depends(require_permission("templates:template:read")),
    db: AsyncSession = Depends(get_db),
) -> list[TemplateDuplicateCandidate]:
    return await tmpl_service.check_template_duplicates(db, ctx=ctx, payload=payload)


@router.post("/templates", response_model=TemplateItem, status_code=status.HTTP_201_CREATED)
async def create_template(
    payload: TemplateCreateRequest,
    ctx: TenantContext = Depends(require_permission("templates:template:write")),
    db: AsyncSession = Depends(get_db),
) -> TemplateItem:
    return await tmpl_service.create_template(db, ctx=ctx, payload=payload)


@router.post(
    "/templates/upload",
    response_model=TemplateItem,
    status_code=status.HTTP_201_CREATED,
)
async def upload_template(
    name: str = Form(...),
    description: str | None = Form(default=None),
    category_id: UUID | None = Form(default=None),
    change_note: str | None = Form(default=None),
    access_scope: str = Form(default="organization"),
    ignore_duplicate_warning: bool = Form(default=False),
    file: UploadFile = File(...),
    ctx: TenantContext = Depends(require_permission("templates:template:write")),
    db: AsyncSession = Depends(get_db),
) -> TemplateItem:
    data = await file.read()
    return await tmpl_service.create_template_from_upload(
        db,
        ctx=ctx,
        name=name,
        description=description,
        category_id=category_id,
        filename=file.filename or "template.docx",
        content_type=file.content_type or "",
        data=data,
        change_note=change_note,
        access_scope=access_scope,
        ignore_duplicate_warning=ignore_duplicate_warning,
    )


@router.post(
    "/templates/seed-samples",
    response_model=list[TemplateItem],
    status_code=status.HTTP_201_CREATED,
)
async def seed_sample_templates(
    ctx: TenantContext = Depends(require_permission("templates:template:write")),
    db: AsyncSession = Depends(get_db),
) -> list[TemplateItem]:
    return await seed_sample_templates_for_org(db, ctx=ctx)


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


@router.post("/templates/{template_id}/archive", response_model=TemplateItem)
async def archive_template(
    template_id: UUID,
    ctx: TenantContext = Depends(require_permission("templates:template:write")),
    db: AsyncSession = Depends(get_db),
) -> TemplateItem:
    return await tmpl_service.archive_template(db, ctx=ctx, template_id=template_id)


@router.post("/templates/{template_id}/restore", response_model=TemplateItem)
async def restore_template(
    template_id: UUID,
    ctx: TenantContext = Depends(require_permission("templates:template:write")),
    db: AsyncSession = Depends(get_db),
) -> TemplateItem:
    return await tmpl_service.restore_template(db, ctx=ctx, template_id=template_id)


@router.get("/templates/{template_id}/versions", response_model=list[TemplateVersionItem])
async def list_template_versions(
    template_id: UUID,
    ctx: TenantContext = Depends(require_permission("templates:template:read")),
    db: AsyncSession = Depends(get_db),
) -> list[TemplateVersionItem]:
    return await tmpl_service.list_template_versions(db, ctx=ctx, template_id=template_id)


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


@router.post(
    "/templates/{template_id}/versions/upload",
    response_model=TemplateVersionItem,
    status_code=status.HTTP_201_CREATED,
)
async def upload_template_version(
    template_id: UUID,
    change_note: str | None = Form(default=None),
    file: UploadFile = File(...),
    ctx: TenantContext = Depends(require_permission("templates:template:write")),
    db: AsyncSession = Depends(get_db),
) -> TemplateVersionItem:
    data = await file.read()
    return await tmpl_service.upload_new_template_version(
        db,
        ctx=ctx,
        template_id=template_id,
        filename=file.filename or "template.docx",
        content_type=file.content_type or "",
        data=data,
        change_note=change_note,
    )


@router.get("/templates/{template_id}/download")
async def download_template(
    template_id: UUID,
    version_id: UUID | None = Query(default=None),
    output_format: str = Query(default="docx", alias="format", pattern="^(docx|pdf)$"),
    ctx: TenantContext = Depends(require_permission("templates:template:read")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    data, mime, filename = await tmpl_service.render_template_file_bytes(
        db,
        ctx=ctx,
        template_id=template_id,
        version_id=version_id,
        output_format=output_format,
    )
    return Response(
        content=data,
        media_type=mime,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/templates/{template_id}/preview-file")
async def preview_template_file(
    template_id: UUID,
    payload: TemplatePreviewFileRequest,
    ctx: TenantContext = Depends(require_permission("templates:template:read")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    data, mime, filename = await tmpl_service.render_template_file_bytes(
        db,
        ctx=ctx,
        template_id=template_id,
        version_id=payload.version_id,
        output_format=payload.output_format,
        variables=payload.variables,
    )
    return Response(
        content=data,
        media_type=mime,
        headers={"Content-Disposition": f'inline; filename="{filename}"'},
    )


@router.post("/templates/{template_id}/webdav-session")
async def create_template_webdav_session(
    template_id: UUID,
    ctx: TenantContext = Depends(require_permission("templates:template:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await tmpl_service.create_template_webdav_session(db, ctx=ctx, template_id=template_id)


@router.get("/templates/{template_id}/logs")
async def list_template_logs(
    template_id: UUID,
    ctx: TenantContext = Depends(require_permission("templates:template:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    return await tmpl_service.list_template_logs(db, ctx=ctx, template_id=template_id)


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
