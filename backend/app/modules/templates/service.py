import asyncio
import html
import io
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from docxtpl import DocxTemplate
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import TenantContext
from app.core.exceptions import AppError, NotFoundError
from app.modules.audit.service import record_audit_log
from app.modules.contracts.models import Contract, ContractCategory, ContractParty
from app.modules.counterparties.models import Counterparty
from app.modules.documents import service as doc_service
from app.modules.documents.models import Document, DocumentVersion
from app.modules.documents.schemas import DocumentItem
from app.modules.templates.models import Clause, ClauseVersion, Template, TemplateVersion
from app.modules.templates.renderer import (
    extract_placeholders,
    extract_placeholders_from_docx,
    html_to_plain_text,
    render_docx_bytes,
    render_pdf_bytes,
    substitute_variables,
    tiptap_json_to_html,
    tiptap_json_to_text,
)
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

DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def _label_for_key(key: str) -> str:
    return key.replace("_", " ").replace(".", " ").strip().title()


def _infer_field_type(key: str) -> str:
    k = key.lower()
    if "date" in k:
        return "date"
    if "value" in k or "amount" in k or "price" in k or "fee" in k:
        return "currency"
    if "counterparty" in k:
        return "counterparty"
    if "organization" in k or k == "party_name":
        return "organization"
    return "text"


def _build_default_schema(keys: list[str]) -> list[dict[str, Any]]:
    return [
        {
            "key": k,
            "label": _label_for_key(k),
            "type": _infer_field_type(k),
            "required": k in {"contract_title", "counterparty_name", "effective_date"},
            "options": [],
            "default": None,
            "contract_field": k
            if k
            in {
                "contract_title",
                "contract_number",
                "contract_value",
                "currency",
                "effective_date",
                "expiry_date",
                "governing_law",
                "counterparty_name",
                "organization_name",
            }
            else None,
        }
        for k in keys
    ]


def _clause_ver_item(v: ClauseVersion) -> ClauseVersionItem:
    return ClauseVersionItem(
        id=v.id,
        clause_id=v.clause_id,
        version_number=v.version_number,
        variant_label=v.variant_label,
        content_html=v.content_html,
        content_json=v.content_json or {},
        content_text=v.content_text,
        placeholders=v.placeholders or [],
        created_at=v.created_at,
    )


async def _clause_item(db: AsyncSession, c: Clause) -> ClauseItem:
    cur = await db.get(ClauseVersion, c.current_version_id) if c.current_version_id else None
    return ClauseItem(
        id=c.id,
        organization_id=c.organization_id,
        title=c.title,
        category=c.category,
        is_active=c.is_active,
        current_version=_clause_ver_item(cur) if cur else None,
        created_at=c.created_at,
    )


def _tmpl_ver_item(v: TemplateVersion) -> TemplateVersionItem:
    return TemplateVersionItem(
        id=v.id,
        template_id=v.template_id,
        version_number=v.version_number,
        content_json=v.content_json or {},
        content_html=v.content_html,
        docx_document_version_id=v.docx_document_version_id,
        original_filename=v.original_filename,
        mime_type=v.mime_type,
        change_note=v.change_note,
        variables_schema=v.variables_schema or [],
        created_at=v.created_at,
    )


async def _tmpl_item(db: AsyncSession, t: Template) -> TemplateItem:
    cur = await db.get(TemplateVersion, t.current_version_id) if t.current_version_id else None
    cat_name = None
    if t.category_id:
        cat = await db.get(ContractCategory, t.category_id)
        if cat:
            cat_name = cat.name
    return TemplateItem(
        id=t.id,
        organization_id=t.organization_id,
        name=t.name,
        description=t.description,
        category_id=t.category_id,
        category_name=cat_name,
        template_format=t.template_format,
        access_scope=t.access_scope or "organization",
        is_active=t.is_active,
        archived_at=t.archived_at,
        current_version=_tmpl_ver_item(cur) if cur else None,
        created_at=t.created_at,
        updated_at=t.updated_at,
    )


async def list_clauses(
    db: AsyncSession, *, ctx: TenantContext, category: str | None = None
) -> list[ClauseItem]:
    stmt = select(Clause).where(Clause.organization_id == ctx.organization_id)
    if category:
        stmt = stmt.where(Clause.category == category)
    rows = (await db.execute(stmt.order_by(Clause.title.asc()))).scalars().all()
    return [await _clause_item(db, c) for c in rows]


async def create_clause(
    db: AsyncSession, *, ctx: TenantContext, payload: ClauseCreateRequest
) -> ClauseItem:
    clause = Clause(
        organization_id=ctx.organization_id,
        title=payload.title.strip(),
        category=payload.category,
        created_by_user_id=ctx.user_id,
    )
    db.add(clause)
    await db.flush()

    text_val = (
        payload.content_text
        or tiptap_json_to_text(payload.content_json)
        or html_to_plain_text(payload.content_html)
    )
    html_val = (
        payload.content_html
        or tiptap_json_to_html(payload.content_json)
        or f"<p>{html.escape(text_val)}</p>"
    )
    ver = ClauseVersion(
        organization_id=ctx.organization_id,
        clause_id=clause.id,
        version_number=1,
        variant_label=payload.variant_label,
        content_html=html_val,
        content_json=payload.content_json,
        content_text=text_val,
        placeholders=extract_placeholders(text_val),
        created_by_user_id=ctx.user_id,
    )
    db.add(ver)
    await db.flush()
    clause.current_version_id = ver.id
    await db.commit()
    return await _clause_item(db, clause)


async def get_clause(db: AsyncSession, *, ctx: TenantContext, clause_id: UUID) -> ClauseItem:
    c = (
        await db.execute(
            select(Clause).where(
                Clause.id == clause_id,
                Clause.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not c:
        raise NotFoundError("Clause not found.")
    return await _clause_item(db, c)


async def update_clause(
    db: AsyncSession, *, ctx: TenantContext, clause_id: UUID, payload: ClauseUpdateRequest
) -> ClauseItem:
    c = (
        await db.execute(
            select(Clause).where(
                Clause.id == clause_id,
                Clause.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not c:
        raise NotFoundError("Clause not found.")
    if payload.title is not None:
        c.title = payload.title.strip()
    if payload.category is not None:
        c.category = payload.category
    if payload.is_active is not None:
        c.is_active = payload.is_active
    await db.commit()
    await db.refresh(c)
    return await _clause_item(db, c)


async def add_clause_version(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    clause_id: UUID,
    payload: ClauseVersionCreateRequest,
) -> ClauseVersionItem:
    c = (
        await db.execute(
            select(Clause).where(
                Clause.id == clause_id,
                Clause.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not c:
        raise NotFoundError("Clause not found.")

    max_ver = (
        await db.execute(
            select(func.coalesce(func.max(ClauseVersion.version_number), 0)).where(
                ClauseVersion.organization_id == ctx.organization_id,
                ClauseVersion.clause_id == c.id,
            )
        )
    ).scalar_one()
    text_val = (
        payload.content_text
        or tiptap_json_to_text(payload.content_json)
        or html_to_plain_text(payload.content_html)
    )
    html_val = (
        payload.content_html
        or tiptap_json_to_html(payload.content_json)
        or f"<p>{html.escape(text_val)}</p>"
    )
    ver = ClauseVersion(
        organization_id=ctx.organization_id,
        clause_id=c.id,
        version_number=int(max_ver) + 1,
        variant_label=payload.variant_label,
        content_html=html_val,
        content_json=payload.content_json,
        content_text=text_val,
        placeholders=extract_placeholders(text_val),
        created_by_user_id=ctx.user_id,
    )
    db.add(ver)
    await db.flush()
    c.current_version_id = ver.id
    await db.commit()
    return _clause_ver_item(ver)


async def list_templates(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    q: str | None = None,
    category_id: UUID | None = None,
    include_archived: bool = False,
) -> list[TemplateItem]:
    stmt = select(Template).where(Template.organization_id == ctx.organization_id)
    if not include_archived:
        stmt = stmt.where(Template.archived_at.is_(None), Template.is_active.is_(True))
    if category_id:
        stmt = stmt.where(Template.category_id == category_id)
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(or_(Template.name.ilike(pattern), Template.description.ilike(pattern)))
    rows = (await db.execute(stmt.order_by(Template.updated_at.desc()))).scalars().all()
    return [await _tmpl_item(db, t) for t in rows]


async def list_template_versions(
    db: AsyncSession, *, ctx: TenantContext, template_id: UUID
) -> list[TemplateVersionItem]:
    t = (
        await db.execute(
            select(Template).where(
                Template.id == template_id,
                Template.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not t:
        raise NotFoundError("Template not found.")
    rows = (
        (
            await db.execute(
                select(TemplateVersion)
                .where(
                    TemplateVersion.organization_id == ctx.organization_id,
                    TemplateVersion.template_id == t.id,
                )
                .order_by(TemplateVersion.version_number.desc())
            )
        )
        .scalars()
        .all()
    )
    return [_tmpl_ver_item(v) for v in rows]


async def create_template(
    db: AsyncSession, *, ctx: TenantContext, payload: TemplateCreateRequest
) -> TemplateItem:
    if payload.category_id:
        cat = (
            await db.execute(
                select(ContractCategory).where(
                    ContractCategory.id == payload.category_id,
                    ContractCategory.organization_id == ctx.organization_id,
                )
            )
        ).scalar_one_or_none()
        if not cat:
            raise NotFoundError("Contract category not found.")

    tmpl = Template(
        organization_id=ctx.organization_id,
        name=payload.name.strip(),
        description=payload.description,
        category_id=payload.category_id,
        template_format=payload.template_format,
        access_scope=payload.access_scope,
        created_by_user_id=ctx.user_id,
    )
    db.add(tmpl)
    await db.flush()

    html_val = payload.content_html or tiptap_json_to_html(payload.content_json)
    text_val = tiptap_json_to_text(payload.content_json) or html_to_plain_text(html_val)
    auto_schema = _build_default_schema(extract_placeholders(text_val))
    schema_list = (
        [v.model_dump() for v in payload.variables_schema]
        if payload.variables_schema
        else auto_schema
    )

    ver = TemplateVersion(
        organization_id=ctx.organization_id,
        template_id=tmpl.id,
        version_number=1,
        content_json=payload.content_json,
        content_html=html_val,
        docx_document_version_id=payload.docx_document_version_id,
        change_note=payload.change_note or "Initial version",
        variables_schema=schema_list,
        created_by_user_id=ctx.user_id,
    )
    db.add(ver)
    await db.flush()
    tmpl.current_version_id = ver.id
    await record_audit_log(
        db,
        action="template.created",
        resource_type="template",
        resource_id=tmpl.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        after_state={"name": tmpl.name, "format": tmpl.template_format},
    )
    await db.commit()
    return await _tmpl_item(db, tmpl)


async def create_template_from_upload(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    name: str,
    description: str | None,
    category_id: UUID | None,
    filename: str,
    content_type: str,
    data: bytes,
    change_note: str | None = None,
) -> TemplateItem:
    """Create a contract template by uploading a DOCX (or TXT/MD) source file to object storage."""
    if not data:
        raise AppError("Uploaded file is empty.", code="EMPTY_FILE", status_code=422)

    if category_id:
        cat = (
            await db.execute(
                select(ContractCategory).where(
                    ContractCategory.id == category_id,
                    ContractCategory.organization_id == ctx.organization_id,
                )
            )
        ).scalar_one_or_none()
        if not cat:
            raise NotFoundError("Contract category not found.")

    lower_name = (filename or "template.docx").lower()
    is_docx = lower_name.endswith(".docx") or content_type == DOCX_MIME
    if is_docx:
        if not data.startswith(b"PK\x03\x04"):
            raise AppError(
                "Invalid DOCX file. Upload a valid Microsoft Word .docx document.",
                code="INVALID_DOCX",
                status_code=422,
            )
        keys, plain_text = await asyncio.to_thread(extract_placeholders_from_docx, data)
        effective_mime = DOCX_MIME
        tmpl_format = "docx"
    elif lower_name.endswith((".txt", ".md")):
        plain_text = data.decode("utf-8", errors="replace")
        keys = extract_placeholders(plain_text)
        effective_mime = "text/plain"
        tmpl_format = "tiptap"
    else:
        raise AppError(
            "Supported template files are .docx, .txt, and .md.",
            code="UNSUPPORTED_FILE_TYPE",
            status_code=422,
        )

    doc, doc_ver = await doc_service.create_system_document(
        db,
        ctx=ctx,
        title=f"Template: {name.strip()}",
        filename=filename or "template.docx",
        mime_type=effective_mime,
        data=data,
        document_type="template_source",
        contract_id=None,
        source_type="template_upload",
    )

    tmpl = Template(
        organization_id=ctx.organization_id,
        name=name.strip(),
        description=description,
        category_id=category_id,
        template_format=tmpl_format,
        created_by_user_id=ctx.user_id,
    )
    db.add(tmpl)
    await db.flush()

    html_paragraphs = "".join(
        f"<p>{html.escape(line)}</p>" for line in plain_text.splitlines() if line.strip()
    )
    ver = TemplateVersion(
        organization_id=ctx.organization_id,
        template_id=tmpl.id,
        version_number=1,
        content_json={},
        content_html=html_paragraphs,
        docx_document_version_id=doc_ver.id if is_docx else None,
        original_filename=filename,
        mime_type=effective_mime,
        change_note=change_note or "Uploaded source document",
        variables_schema=_build_default_schema(keys),
        created_by_user_id=ctx.user_id,
    )
    db.add(ver)
    await db.flush()
    tmpl.current_version_id = ver.id
    await record_audit_log(
        db,
        action="template.uploaded",
        resource_type="template",
        resource_id=tmpl.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        after_state={"filename": filename, "document_id": str(doc.id), "fields": keys},
    )
    await db.commit()
    return await _tmpl_item(db, tmpl)


async def upload_new_template_version(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    template_id: UUID,
    filename: str,
    content_type: str,
    data: bytes,
    change_note: str | None = None,
) -> TemplateVersionItem:
    """Replace a template file as a new immutable version while keeping older versions intact."""
    t = (
        await db.execute(
            select(Template).where(
                Template.id == template_id,
                Template.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not t:
        raise NotFoundError("Template not found.")
    if not data or not data.startswith(b"PK\x03\x04"):
        raise AppError(
            "Upload a valid Microsoft Word .docx file.",
            code="INVALID_DOCX",
            status_code=422,
        )

    keys, plain_text = await asyncio.to_thread(extract_placeholders_from_docx, data)
    _, doc_ver = await doc_service.create_system_document(
        db,
        ctx=ctx,
        title=f"Template: {t.name}",
        filename=filename or f"{t.name}.docx",
        mime_type=DOCX_MIME,
        data=data,
        document_type="template_source",
        contract_id=None,
        source_type="template_upload",
    )

    max_ver = (
        await db.execute(
            select(func.coalesce(func.max(TemplateVersion.version_number), 0)).where(
                TemplateVersion.organization_id == ctx.organization_id,
                TemplateVersion.template_id == t.id,
            )
        )
    ).scalar_one()
    html_paragraphs = "".join(
        f"<p>{html.escape(line)}</p>" for line in plain_text.splitlines() if line.strip()
    )
    ver = TemplateVersion(
        organization_id=ctx.organization_id,
        template_id=t.id,
        version_number=int(max_ver) + 1,
        content_json={},
        content_html=html_paragraphs,
        docx_document_version_id=doc_ver.id,
        original_filename=filename,
        mime_type=DOCX_MIME,
        change_note=change_note or "Replaced source document",
        variables_schema=_build_default_schema(keys),
        created_by_user_id=ctx.user_id,
    )
    db.add(ver)
    await db.flush()
    t.template_format = "docx"
    t.current_version_id = ver.id
    await record_audit_log(
        db,
        action="template.version.uploaded",
        resource_type="template",
        resource_id=t.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        after_state={"version_number": ver.version_number, "filename": filename},
    )
    await db.commit()
    return _tmpl_ver_item(ver)


async def get_template(db: AsyncSession, *, ctx: TenantContext, template_id: UUID) -> TemplateItem:
    t = (
        await db.execute(
            select(Template).where(
                Template.id == template_id,
                Template.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not t:
        raise NotFoundError("Template not found.")
    return await _tmpl_item(db, t)


async def update_template(
    db: AsyncSession, *, ctx: TenantContext, template_id: UUID, payload: TemplateUpdateRequest
) -> TemplateItem:
    t = (
        await db.execute(
            select(Template).where(
                Template.id == template_id,
                Template.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not t:
        raise NotFoundError("Template not found.")
    if payload.name is not None:
        t.name = payload.name.strip()
    if payload.description is not None:
        t.description = payload.description
    if payload.category_id is not None:
        t.category_id = payload.category_id
    if payload.access_scope is not None:
        t.access_scope = payload.access_scope
    if payload.is_active is not None:
        t.is_active = payload.is_active
        t.archived_at = None if payload.is_active else datetime.now(UTC)
    await db.commit()
    await db.refresh(t)
    return await _tmpl_item(db, t)


async def archive_template(
    db: AsyncSession, *, ctx: TenantContext, template_id: UUID
) -> TemplateItem:
    t = (
        await db.execute(
            select(Template).where(
                Template.id == template_id,
                Template.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not t:
        raise NotFoundError("Template not found.")
    t.is_active = False
    t.archived_at = datetime.now(UTC)
    await record_audit_log(
        db,
        action="template.archived",
        resource_type="template",
        resource_id=t.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
    )
    await db.commit()
    await db.refresh(t)
    return await _tmpl_item(db, t)


async def restore_template(
    db: AsyncSession, *, ctx: TenantContext, template_id: UUID
) -> TemplateItem:
    t = (
        await db.execute(
            select(Template).where(
                Template.id == template_id,
                Template.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not t:
        raise NotFoundError("Template not found.")
    t.is_active = True
    t.archived_at = None
    await record_audit_log(
        db,
        action="template.restored",
        resource_type="template",
        resource_id=t.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
    )
    await db.commit()
    await db.refresh(t)
    return await _tmpl_item(db, t)


async def add_template_version(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    template_id: UUID,
    payload: TemplateVersionCreateRequest,
) -> TemplateVersionItem:
    t = (
        await db.execute(
            select(Template).where(
                Template.id == template_id,
                Template.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not t:
        raise NotFoundError("Template not found.")

    max_ver = (
        await db.execute(
            select(func.coalesce(func.max(TemplateVersion.version_number), 0)).where(
                TemplateVersion.organization_id == ctx.organization_id,
                TemplateVersion.template_id == t.id,
            )
        )
    ).scalar_one()
    prev_ver = await db.get(TemplateVersion, t.current_version_id) if t.current_version_id else None
    html_val = payload.content_html or tiptap_json_to_html(payload.content_json)
    text_val = tiptap_json_to_text(payload.content_json) or html_to_plain_text(html_val)
    auto_schema = _build_default_schema(extract_placeholders(text_val))
    schema_list = (
        [v.model_dump() for v in payload.variables_schema]
        if payload.variables_schema
        else (prev_ver.variables_schema if prev_ver and not html_val else auto_schema)
    )

    ver = TemplateVersion(
        organization_id=ctx.organization_id,
        template_id=t.id,
        version_number=int(max_ver) + 1,
        content_json=payload.content_json or (prev_ver.content_json if prev_ver else {}),
        content_html=html_val or (prev_ver.content_html if prev_ver else ""),
        docx_document_version_id=payload.docx_document_version_id
        or (prev_ver.docx_document_version_id if prev_ver else None),
        original_filename=prev_ver.original_filename if prev_ver else None,
        mime_type=prev_ver.mime_type if prev_ver else None,
        change_note=payload.change_note or "Updated template",
        variables_schema=schema_list,
        created_by_user_id=ctx.user_id,
    )
    db.add(ver)
    await db.flush()
    t.current_version_id = ver.id
    await db.commit()
    return _tmpl_ver_item(ver)


async def _resolve_variables(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    contract_id: UUID | None,
    schema_list: list[dict[str, Any]],
    provided: dict[str, Any],
) -> dict[str, Any]:
    merged: dict[str, Any] = {
        "organization_name": ctx.organization.name,
        "party_name": ctx.organization.name,
    }
    for spec in schema_list:
        if spec.get("default"):
            merged[spec["key"]] = spec["default"]

    if contract_id:
        contract = (
            await db.execute(
                select(Contract).where(
                    Contract.id == contract_id,
                    Contract.organization_id == ctx.organization_id,
                    Contract.deleted_at.is_(None),
                )
            )
        ).scalar_one_or_none()
        if not contract:
            raise NotFoundError("Target contract not found.")
        merged.update(
            {
                "contract_number": contract.contract_number,
                "contract_title": contract.title,
                "contract_value": str(contract.contract_value or ""),
                "currency": contract.currency,
                "effective_date": contract.effective_date.isoformat()
                if contract.effective_date
                else "",
                "expiry_date": contract.expiry_date.isoformat() if contract.expiry_date else "",
                "governing_law": contract.governing_law or "",
            }
        )
        cp_name = (
            await db.execute(
                select(Counterparty.legal_name)
                .join(
                    ContractParty,
                    (ContractParty.counterparty_id == Counterparty.id)
                    & (ContractParty.organization_id == Counterparty.organization_id),
                )
                .where(
                    ContractParty.organization_id == ctx.organization_id,
                    ContractParty.contract_id == contract.id,
                )
                .order_by(ContractParty.is_primary.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        if cp_name:
            merged["counterparty_name"] = cp_name

    merged.update({k: v for k, v in provided.items() if v is not None})
    return merged


def _validate_required_fields(schema_list: list[dict[str, Any]], variables: dict[str, Any]) -> None:
    missing = [
        spec.get("label") or spec["key"]
        for spec in schema_list
        if spec.get("required")
        and (variables.get(spec["key"]) is None or str(variables.get(spec["key"])).strip() == "")
    ]
    if missing:
        raise AppError(
            f"Missing required template fields: {', '.join(missing)}.",
            code="MISSING_TEMPLATE_FIELDS",
            status_code=422,
            details=[{"missing_fields": missing}],
        )


async def preview_template(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    template_id: UUID,
    payload: TemplatePreviewRequest,
) -> TemplatePreviewResponse:
    t = (
        await db.execute(
            select(Template).where(
                Template.id == template_id,
                Template.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not t or not t.current_version_id:
        raise NotFoundError("Template not found.")
    ver = await db.get(TemplateVersion, t.current_version_id)
    assert ver is not None

    variables = await _resolve_variables(
        db,
        ctx=ctx,
        contract_id=payload.contract_id,
        schema_list=ver.variables_schema or [],
        provided=payload.variables,
    )
    raw_html = ver.content_html or tiptap_json_to_html(ver.content_json)
    rendered_html, missing = substitute_variables(raw_html, variables)
    raw_text = tiptap_json_to_text(ver.content_json) or html_to_plain_text(raw_html)
    rendered_text, _ = substitute_variables(raw_text, variables)

    return TemplatePreviewResponse(
        rendered_html=rendered_html,
        rendered_text=rendered_text,
        placeholders=extract_placeholders(raw_text or raw_html),
        missing_variables=missing,
    )


async def generate_document_from_template(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    template_id: UUID,
    payload: TemplateGenerateRequest,
) -> DocumentItem:
    t = (
        await db.execute(
            select(Template).where(
                Template.id == template_id,
                Template.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not t or not t.current_version_id:
        raise NotFoundError("Template not found.")
    ver = await db.get(TemplateVersion, t.current_version_id)
    assert ver is not None

    variables = await _resolve_variables(
        db,
        ctx=ctx,
        contract_id=payload.contract_id,
        schema_list=ver.variables_schema or [],
        provided=payload.variables,
    )
    if payload.strict_required:
        _validate_required_fields(ver.variables_schema or [], variables)

    doc_title = payload.document_title or f"{t.name}"
    if payload.output_format == "docx" and ver.docx_document_version_id:
        src_ver = (
            await db.execute(
                select(DocumentVersion).where(
                    DocumentVersion.id == ver.docx_document_version_id,
                    DocumentVersion.organization_id == ctx.organization_id,
                )
            )
        ).scalar_one_or_none()
        if not src_ver:
            raise NotFoundError("Template DOCX source version not found.")
        raw_docx = await asyncio.to_thread(
            doc_service._read_s3_object, src_ver.storage_bucket, src_ver.storage_key
        )

        def _render_docxtpl() -> bytes:
            tpl = DocxTemplate(io.BytesIO(raw_docx))
            tpl.render(variables)
            out = io.BytesIO()
            tpl.save(out)
            return out.getvalue()

        file_bytes = await asyncio.to_thread(_render_docxtpl)
        mime = DOCX_MIME
        filename = f"{doc_title}.docx"
    else:
        raw_text = (
            tiptap_json_to_text(ver.content_json) or html_to_plain_text(ver.content_html) or t.name
        )
        rendered_text, _ = substitute_variables(raw_text, variables)
        if payload.output_format == "docx":
            file_bytes = await asyncio.to_thread(render_docx_bytes, doc_title, rendered_text)
            mime = DOCX_MIME
            filename = f"{doc_title}.docx"
        else:
            file_bytes = await asyncio.to_thread(render_pdf_bytes, doc_title, rendered_text)
            mime = "application/pdf"
            filename = f"{doc_title}.pdf"

    doc, doc_ver = await doc_service.create_system_document(
        db,
        ctx=ctx,
        title=doc_title,
        filename=filename,
        mime_type=mime,
        data=file_bytes,
        document_type="contract_draft",
        contract_id=payload.contract_id,
        source_type="template_gen",
    )

    doc_model = await db.get(Document, doc.id)
    if doc_model:
        doc_model.source_template_id = t.id
        doc_model.source_template_version_id = ver.id
    doc_ver.version_description = f"Generated from template '{t.name}' v{ver.version_number}"

    if payload.contract_id:
        contract = await db.get(Contract, payload.contract_id)
        if contract:
            contract.template_id = t.id
            contract.source_template_version_id = ver.id
            contract.primary_document_id = doc.id

    await record_audit_log(
        db,
        action="template.document.generated",
        resource_type="document",
        resource_id=doc.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        after_state={
            "template_id": str(t.id),
            "template_version_id": str(ver.id),
            "template_version_number": ver.version_number,
            "format": payload.output_format,
        },
    )
    await db.commit()
    return await doc_service.get_document(db, ctx=ctx, document_id=doc.id)
