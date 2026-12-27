import csv
import io
from datetime import UTC, date, datetime, timedelta
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import TenantContext
from app.core.exceptions import NotFoundError
from app.modules.ai.models import DocumentChunk
from app.modules.audit.models import AuditLog
from app.modules.contracts.models import (
    Contract,
    ContractCategory,
    ContractParty,
    ContractStatus,
)
from app.modules.counterparties.models import Counterparty
from app.modules.documents import service as doc_service
from app.modules.documents.models import Document, DocumentVersion
from app.modules.rbac.deps import require_permission
from app.modules.renewals.models import Obligation
from app.modules.reports.models import ReportExport, SavedFilter
from app.modules.templates.models import Clause
from app.modules.templates.renderer import render_pdf_bytes
from app.modules.workflows.models import ApprovalRequest

router = APIRouter(tags=["Analytics, Unified Search & Reports"])


class SavedFilterCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    entity_type: str = Field(default="contract", pattern="^(contract|counterparty|report)$")
    filter_definition: dict[str, Any] = Field(default_factory=dict)
    is_shared: bool = False


class ReportExportCreate(BaseModel):
    report_type: str = Field(
        default="contracts_portfolio",
        pattern="^(contracts_portfolio|obligations_tracker|audit_summary)$",
    )
    export_format: str = Field(default="csv", pattern="^(csv|pdf)$")
    filters: dict[str, Any] = Field(default_factory=dict)


@router.get("/search")
async def unified_search(
    q: str = Query(min_length=1, max_length=200),
    limit: int = Query(default=6, ge=1, le=20),
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Tenant-isolated unified search across contracts, counterparties, docs, clauses, chunks."""
    term = q.strip()
    like_term = f"%{term}%"

    contracts = (
        (
            await db.execute(
                select(Contract)
                .where(
                    Contract.organization_id == ctx.organization_id,
                    Contract.deleted_at.is_(None),
                    or_(
                        Contract.title.ilike(like_term),
                        Contract.contract_number.ilike(like_term),
                        Contract.description.ilike(like_term),
                    ),
                )
                .order_by(Contract.updated_at.desc())
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )

    counterparties = (
        (
            await db.execute(
                select(Counterparty)
                .where(
                    Counterparty.organization_id == ctx.organization_id,
                    Counterparty.deleted_at.is_(None),
                    or_(
                        Counterparty.legal_name.ilike(like_term),
                        Counterparty.trade_name.ilike(like_term),
                        Counterparty.gstin.ilike(like_term),
                        Counterparty.pan.ilike(like_term),
                    ),
                )
                .order_by(Counterparty.legal_name.asc())
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )

    documents = (
        (
            await db.execute(
                select(Document)
                .where(
                    Document.organization_id == ctx.organization_id,
                    Document.deleted_at.is_(None),
                    Document.title.ilike(like_term),
                )
                .order_by(Document.updated_at.desc())
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )

    clauses = (
        (
            await db.execute(
                select(Clause)
                .where(
                    Clause.organization_id == ctx.organization_id,
                    Clause.title.ilike(like_term),
                )
                .order_by(Clause.title.asc())
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )

    chunks = (
        (
            await db.execute(
                select(DocumentChunk)
                .where(
                    DocumentChunk.organization_id == ctx.organization_id,
                    DocumentChunk.content.ilike(like_term),
                )
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )

    return {
        "query": term,
        "contracts": [
            {
                "id": str(c.id),
                "contract_number": c.contract_number,
                "title": c.title,
                "currency": c.currency,
                "contract_value": float(c.contract_value) if c.contract_value is not None else None,
            }
            for c in contracts
        ],
        "counterparties": [
            {
                "id": str(cp.id),
                "legal_name": cp.legal_name,
                "organization_type": cp.organization_type,
                "gstin": cp.gstin,
            }
            for cp in counterparties
        ],
        "documents": [
            {
                "id": str(d.id),
                "title": d.title,
                "contract_id": str(d.contract_id) if d.contract_id else None,
            }
            for d in documents
        ],
        "clauses": [
            {"id": str(cl.id), "title": cl.title, "category": cl.category} for cl in clauses
        ],
        "document_chunks": [
            {
                "id": str(ch.id),
                "document_id": str(ch.document_id),
                "contract_id": str(ch.contract_id) if ch.contract_id else None,
                "page_number": ch.page_number or 1,
                "snippet": ch.content[:140],
            }
            for ch in chunks
        ],
    }


@router.get("/analytics/dashboard")
async def analytics_dashboard(
    ctx: TenantContext = Depends(require_permission("reports:analytics:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Real PostgreSQL portfolio KPIs, status/category breakdowns, obligations & SLA turnaround."""
    org_id = ctx.organization_id
    today = date.today()
    in_30_days = today + timedelta(days=30)

    total_contracts, total_value = (
        await db.execute(
            select(
                func.count(Contract.id),
                func.coalesce(func.sum(Contract.contract_value), 0),
            ).where(Contract.organization_id == org_id, Contract.deleted_at.is_(None))
        )
    ).one()

    active_contracts = (
        await db.execute(
            select(func.count(Contract.id))
            .join(
                ContractStatus,
                (ContractStatus.id == Contract.status_id)
                & (ContractStatus.organization_id == Contract.organization_id),
            )
            .where(
                Contract.organization_id == org_id,
                Contract.deleted_at.is_(None),
                ContractStatus.semantic_group.in_(["active", "signed"]),
            )
        )
    ).scalar_one()

    expiring_30d = (
        await db.execute(
            select(func.count(Contract.id)).where(
                Contract.organization_id == org_id,
                Contract.deleted_at.is_(None),
                Contract.expiry_date.is_not(None),
                Contract.expiry_date >= today,
                Contract.expiry_date <= in_30_days,
            )
        )
    ).scalar_one()

    pending_approvals = (
        await db.execute(
            select(func.count(ApprovalRequest.id)).where(
                ApprovalRequest.organization_id == org_id,
                ApprovalRequest.status == "pending",
            )
        )
    ).scalar_one()

    open_obligations = (
        await db.execute(
            select(func.count(Obligation.id)).where(
                Obligation.organization_id == org_id,
                Obligation.status == "pending",
            )
        )
    ).scalar_one()

    overdue_obligations = (
        await db.execute(
            select(func.count(Obligation.id)).where(
                Obligation.organization_id == org_id,
                Obligation.status == "pending",
                Obligation.due_date.is_not(None),
                Obligation.due_date < today,
            )
        )
    ).scalar_one()

    # Live lifecycle stages across all active (non-deleted) contracts
    from app.modules.contracts.stage import compute_live_stages_map

    live_contracts = (
        (
            await db.execute(
                select(Contract).where(
                    Contract.organization_id == org_id,
                    Contract.deleted_at.is_(None),
                )
            )
        )
        .scalars()
        .all()
    )
    stage_map = await compute_live_stages_map(db, org_id, live_contracts)
    stage_buckets: dict[str, dict] = {}
    for c in live_contracts:
        sname, stone = stage_map.get(c.id, ("Draft", "neutral"))
        b = stage_buckets.setdefault(
            sname,
            {"status_name": sname, "color_token": stone, "count": 0, "total_value": 0.0},
        )
        b["count"] += 1
        b["total_value"] += float(c.contract_value or 0)
    by_status_live = sorted(stage_buckets.values(), key=lambda x: (-x["count"], x["status_name"]))

    by_category_rows = (
        await db.execute(
            select(
                ContractCategory.name,
                func.count(Contract.id),
                func.coalesce(func.sum(Contract.contract_value), 0),
            )
            .join(
                Contract,
                (Contract.category_id == ContractCategory.id)
                & (Contract.organization_id == ContractCategory.organization_id)
                & (Contract.deleted_at.is_(None)),
                isouter=True,
            )
            .where(ContractCategory.organization_id == org_id)
            .group_by(ContractCategory.id, ContractCategory.name)
            .order_by(func.count(Contract.id).desc())
        )
    ).all()

    top_cp_rows = (
        await db.execute(
            select(
                Counterparty.id,
                Counterparty.legal_name,
                func.count(func.distinct(Contract.id)),
                func.coalesce(func.sum(Contract.contract_value), 0),
            )
            .join(
                ContractParty,
                (ContractParty.counterparty_id == Counterparty.id)
                & (ContractParty.organization_id == Counterparty.organization_id),
            )
            .join(
                Contract,
                (Contract.id == ContractParty.contract_id)
                & (Contract.organization_id == ContractParty.organization_id)
                & (Contract.deleted_at.is_(None)),
            )
            .where(
                Counterparty.organization_id == org_id,
                Counterparty.deleted_at.is_(None),
                ContractParty.party_role != "internal",
            )
            .group_by(Counterparty.id, Counterparty.legal_name)
            .order_by(func.coalesce(func.sum(Contract.contract_value), 0).desc())
            .limit(5)
        )
    ).all()

    decided_approvals = (
        (
            await db.execute(
                select(ApprovalRequest).where(
                    ApprovalRequest.organization_id == org_id,
                    ApprovalRequest.status.in_(["approved", "rejected"]),
                )
            )
        )
        .scalars()
        .all()
    )
    avg_hours = (
        round(
            sum((a.updated_at - a.created_at).total_seconds() / 3600.0 for a in decided_approvals)
            / len(decided_approvals),
            2,
        )
        if decided_approvals
        else 0.0
    )

    from app.modules.auth.models import User
    from app.modules.collaboration.models import ActionItem
    from app.modules.organizations.models import OrganizationMembership
    from app.modules.workflows.models import ApprovalDecision

    executed_count = (
        await db.execute(
            select(func.count(Contract.id))
            .join(
                ContractStatus,
                (ContractStatus.id == Contract.status_id)
                & (ContractStatus.organization_id == Contract.organization_id),
            )
            .where(
                Contract.organization_id == org_id,
                Contract.deleted_at.is_(None),
                ContractStatus.semantic_group.in_(["signed", "active"]),
            )
        )
    ).scalar_one()

    rejected_count = (
        await db.execute(
            select(func.count(ApprovalRequest.id)).where(
                ApprovalRequest.organization_id == org_id,
                ApprovalRequest.status == "rejected",
            )
        )
    ).scalar_one()

    negotiation_count = (
        await db.execute(
            select(func.count(Contract.id))
            .join(
                ContractStatus,
                (ContractStatus.id == Contract.status_id)
                & (ContractStatus.organization_id == Contract.organization_id),
            )
            .where(
                Contract.organization_id == org_id,
                Contract.deleted_at.is_(None),
                ContractStatus.slug.in_(["negotiation", "internal_review", "review"]),
            )
        )
    ).scalar_one()

    # Team workload per active member
    members = (
        await db.execute(
            select(User.id, User.full_name, OrganizationMembership.job_title)
            .join(OrganizationMembership, OrganizationMembership.user_id == User.id)
            .where(
                OrganizationMembership.organization_id == org_id,
                OrganizationMembership.status == "active",
            )
        )
    ).all()
    team_workload = []
    for uid, full_name, job_title in members:
        owned_c = (
            await db.execute(
                select(func.count(Contract.id)).where(
                    Contract.organization_id == org_id,
                    Contract.owner_user_id == uid,
                    Contract.deleted_at.is_(None),
                )
            )
        ).scalar_one()
        pend_a = (
            await db.execute(
                select(func.count(ApprovalDecision.id)).where(
                    ApprovalDecision.organization_id == org_id,
                    ApprovalDecision.approver_user_id == uid,
                    ApprovalDecision.decision == "pending",
                )
            )
        ).scalar_one()
        open_t = (
            await db.execute(
                select(func.count(ActionItem.id)).where(
                    ActionItem.organization_id == org_id,
                    ActionItem.assigned_to_user_id == uid,
                    ActionItem.status.in_(["open", "in_progress"]),
                )
            )
        ).scalar_one()
        team_workload.append(
            {
                "user_id": str(uid),
                "full_name": full_name,
                "job_title": job_title,
                "owned_contracts": int(owned_c),
                "pending_approvals": int(pend_a),
                "open_tasks": int(open_t),
            }
        )

    return {
        "summary": {
            "total_contracts": int(total_contracts),
            "total_portfolio_value": float(total_value),
            "active_contracts": int(active_contracts),
            "executed_count": int(executed_count),
            "rejected_count": int(rejected_count),
            "negotiation_count": int(negotiation_count),
            "expiring_30d": int(expiring_30d),
            "pending_approvals": int(pending_approvals),
            "open_obligations": int(open_obligations),
            "overdue_obligations": int(overdue_obligations),
            "avg_approval_turnaround_hours": avg_hours,
        },
        "team_workload": team_workload,
        "by_status": by_status_live,
        "by_category": [
            {
                "category_name": row[0],
                "count": int(row[1]),
                "total_value": float(row[2]),
            }
            for row in by_category_rows
        ],
        "top_counterparties": [
            {
                "id": str(row[0]),
                "counterparty_name": row[1],
                "contract_count": int(row[2]),
                "total_value": float(row[3]),
            }
            for row in top_cp_rows
        ],
    }


@router.get("/reports/saved-filters")
async def list_saved_filters(
    ctx: TenantContext = Depends(require_permission("reports:analytics:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (
        (
            await db.execute(
                select(SavedFilter)
                .where(
                    SavedFilter.organization_id == ctx.organization_id,
                    or_(SavedFilter.user_id == ctx.user_id, SavedFilter.is_shared.is_(True)),
                )
                .order_by(SavedFilter.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": str(f.id),
            "name": f.name,
            "entity_type": f.entity_type,
            "filter_definition": f.filter_definition,
            "is_shared": f.is_shared,
            "created_at": f.created_at.isoformat(),
        }
        for f in rows
    ]


@router.post("/reports/saved-filters", status_code=status.HTTP_201_CREATED)
async def create_saved_filter(
    payload: SavedFilterCreate,
    ctx: TenantContext = Depends(require_permission("reports:analytics:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    row = SavedFilter(
        organization_id=ctx.organization_id,
        user_id=ctx.user_id,
        name=payload.name.strip(),
        entity_type=payload.entity_type,
        filter_definition=payload.filter_definition,
        is_shared=payload.is_shared,
    )
    db.add(row)
    await db.commit()
    return {
        "id": str(row.id),
        "name": row.name,
        "entity_type": row.entity_type,
        "filter_definition": row.filter_definition,
        "is_shared": row.is_shared,
        "created_at": row.created_at.isoformat(),
    }


@router.delete("/reports/saved-filters/{filter_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_saved_filter(
    filter_id: UUID,
    ctx: TenantContext = Depends(require_permission("reports:analytics:read")),
    db: AsyncSession = Depends(get_db),
) -> None:
    row = (
        await db.execute(
            select(SavedFilter).where(
                SavedFilter.id == filter_id,
                SavedFilter.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not row:
        raise NotFoundError("Saved filter not found.")
    await db.delete(row)
    await db.commit()


def _serialize_export(exp: ReportExport, download_url: str | None = None) -> dict:
    return {
        "id": str(exp.id),
        "report_type": exp.report_type,
        "export_format": exp.export_format,
        "status": exp.status,
        "document_id": str(exp.document_id) if exp.document_id else None,
        "version_id": str(exp.version_id) if exp.version_id else None,
        "download_url": download_url,
        "created_at": exp.created_at.isoformat(),
        "completed_at": exp.completed_at.isoformat() if exp.completed_at else None,
    }


@router.get("/reports/exports")
async def list_report_exports(
    ctx: TenantContext = Depends(require_permission("reports:analytics:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (
        (
            await db.execute(
                select(ReportExport)
                .where(ReportExport.organization_id == ctx.organization_id)
                .order_by(ReportExport.created_at.desc())
                .limit(50)
            )
        )
        .scalars()
        .all()
    )
    out = []
    for r in rows:
        url = None
        if r.version_id:
            ver = await db.get(DocumentVersion, r.version_id)
            if ver:
                url = doc_service._generate_presigned_get(
                    ver.storage_key, ver.original_filename, ver.mime_type
                )
        out.append(_serialize_export(r, download_url=url))
    return out


@router.post("/reports/export", status_code=status.HTTP_201_CREATED)
async def create_report_export(
    payload: ReportExportCreate,
    ctx: TenantContext = Depends(require_permission("reports:analytics:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    headers_row: list[str] = []
    data_rows: list[list[str]] = []

    if payload.report_type == "contracts_portfolio":
        headers_row = ["Contract Number", "Title", "Currency", "Value", "Expiry Date", "Auto Renew"]
        items = (
            (
                await db.execute(
                    select(Contract)
                    .where(
                        Contract.organization_id == ctx.organization_id,
                        Contract.deleted_at.is_(None),
                    )
                    .order_by(Contract.created_at.desc())
                )
            )
            .scalars()
            .all()
        )
        for c in items:
            data_rows.append(
                [
                    c.contract_number,
                    c.title,
                    c.currency,
                    str(c.contract_value or 0),
                    c.expiry_date.isoformat() if c.expiry_date else "",
                    "yes" if c.auto_renew else "no",
                ]
            )
    elif payload.report_type == "obligations_tracker":
        headers_row = ["Title", "Type", "Status", "Due Date"]
        items = (
            (
                await db.execute(
                    select(Obligation)
                    .where(Obligation.organization_id == ctx.organization_id)
                    .order_by(Obligation.due_date.asc())
                )
            )
            .scalars()
            .all()
        )
        for o in items:
            data_rows.append(
                [
                    o.title,
                    o.obligation_type,
                    o.status,
                    o.due_date.isoformat() if o.due_date else "",
                ]
            )
    else:
        headers_row = ["Action", "Resource Type", "Actor Type", "Created At"]
        items = (
            (
                await db.execute(
                    select(AuditLog)
                    .where(AuditLog.organization_id == ctx.organization_id)
                    .order_by(AuditLog.created_at.desc())
                    .limit(200)
                )
            )
            .scalars()
            .all()
        )
        for a in items:
            data_rows.append([a.action, a.resource_type, a.actor_type, a.created_at.isoformat()])

    if payload.export_format == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(headers_row)
        writer.writerows(data_rows)
        file_bytes = buf.getvalue().encode("utf-8")
        mime_type = "text/csv"
        ext = "csv"
    else:
        lines = [" | ".join(headers_row)]
        lines.extend(" | ".join(r) for r in data_rows[:100])
        file_bytes = render_pdf_bytes(
            f"Clausen Report: {payload.report_type}",
            "\n".join(lines) if len(lines) > 1 else "No records matched.",
        )
        mime_type = "application/pdf"
        ext = "pdf"

    filename = f"{payload.report_type}_{datetime.now(UTC).strftime('%Y%m%d_%H%M%S')}.{ext}"
    doc, ver = await doc_service.create_system_document(
        db,
        ctx=ctx,
        title=f"Report Export — {payload.report_type}",
        filename=filename,
        mime_type=mime_type,
        data=file_bytes,
        document_type="report_export",
        source_type="report_export",
    )

    exp = ReportExport(
        organization_id=ctx.organization_id,
        requested_by_user_id=ctx.user_id,
        report_type=payload.report_type,
        export_format=payload.export_format,
        filters=payload.filters,
        status="completed",
        document_id=doc.id,
        version_id=ver.id,
        completed_at=datetime.now(UTC),
    )
    db.add(exp)
    await db.commit()
    url = doc_service._generate_presigned_get(ver.storage_key, ver.original_filename, ver.mime_type)
    return _serialize_export(exp, download_url=url)


@router.get("/reports/exports/{export_id}")
async def get_report_export(
    export_id: UUID,
    ctx: TenantContext = Depends(require_permission("reports:analytics:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    exp = (
        await db.execute(
            select(ReportExport).where(
                ReportExport.id == export_id,
                ReportExport.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not exp:
        raise NotFoundError("Report export not found.")
    url = None
    if exp.version_id:
        ver = await db.get(DocumentVersion, exp.version_id)
        if ver:
            url = doc_service._generate_presigned_get(
                ver.storage_key, ver.original_filename, ver.mime_type
            )
    return _serialize_export(exp, download_url=url)


@router.get("/audit-logs")
async def list_audit_logs(
    action: str | None = None,
    resource_type: str | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    ctx: TenantContext = Depends(require_permission("audit:log:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    stmt = select(AuditLog).where(AuditLog.organization_id == ctx.organization_id)
    count_stmt = select(func.count(AuditLog.id)).where(
        AuditLog.organization_id == ctx.organization_id
    )
    if action:
        stmt = stmt.where(AuditLog.action.ilike(f"%{action.strip()}%"))
        count_stmt = count_stmt.where(AuditLog.action.ilike(f"%{action.strip()}%"))
    if resource_type:
        stmt = stmt.where(AuditLog.resource_type == resource_type.strip())
        count_stmt = count_stmt.where(AuditLog.resource_type == resource_type.strip())

    total = (await db.execute(count_stmt)).scalar_one()
    rows = (
        (await db.execute(stmt.order_by(AuditLog.created_at.desc()).offset(offset).limit(limit)))
        .scalars()
        .all()
    )

    return {
        "items": [
            {
                "id": str(r.id),
                "action": r.action,
                "resource_type": r.resource_type,
                "resource_id": str(r.resource_id) if r.resource_id else None,
                "actor_user_id": str(r.actor_user_id) if r.actor_user_id else None,
                "actor_type": r.actor_type,
                "request_id": r.request_id,
                "metadata": r.metadata_json,
                "created_at": r.created_at.isoformat(),
            }
            for r in rows
        ],
        "total": int(total),
        "limit": limit,
        "offset": offset,
    }
