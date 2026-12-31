from datetime import UTC, date, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import TenantContext
from app.core.exceptions import NotFoundError
from app.modules.contracts.models import Contract
from app.modules.documents.models import Document
from app.modules.notifications.service import notify_user
from app.modules.rbac.deps import require_permission
from app.modules.renewals.models import ContractRenewal, Obligation, ObligationEvidence

router = APIRouter(tags=["Renewals & Obligations"])


class RenewalScheduleInput(BaseModel):
    renewal_type: str = Field(default="manual", pattern="^(auto|manual|evergreen)$")
    current_term_end: date | None = None
    next_renewal_date: date | None = None
    notice_deadline_date: date | None = None
    reminder_days_before: list[int] = Field(default_factory=lambda: [90, 60, 30, 7])
    notes: str | None = None


class ObligationCreateInput(BaseModel):
    title: str = Field(min_length=2, max_length=255)
    description: str | None = None
    obligation_type: str = Field(default="delivery", max_length=64)
    responsible_party: str = Field(default="our_org", pattern="^(our_org|counterparty)$")
    assigned_to_user_id: UUID | None = None
    due_date: date | None = None
    recurrence_rule: str | None = None


class ObligationUpdateInput(BaseModel):
    title: str | None = None
    description: str | None = None
    due_date: date | None = None
    status: str | None = Field(
        default=None, pattern="^(pending|in_progress|completed|overdue|waived)$"
    )
    assigned_to_user_id: UUID | None = None


class ObligationCompleteInput(BaseModel):
    document_id: UUID | None = None
    notes: str | None = None


async def run_renewal_sweep_for_org(
    db: AsyncSession, *, organization_id: UUID, today: date | None = None
) -> int:
    """Idempotently dispatch renewal notifications matching configured thresholds."""
    ref_date = today or datetime.now(UTC).date()
    rows = (
        await db.execute(
            select(ContractRenewal, Contract)
            .join(
                Contract,
                (Contract.id == ContractRenewal.contract_id)
                & (Contract.organization_id == ContractRenewal.organization_id),
            )
            .where(
                ContractRenewal.organization_id == organization_id,
                ContractRenewal.status.in_(["upcoming", "notified"]),
                Contract.deleted_at.is_(None),
            )
        )
    ).all()

    dispatched = 0
    for ren, contract in rows:
        target_date = ren.notice_deadline_date or ren.next_renewal_date or ren.current_term_end
        if not target_date:
            continue
        days_left = (target_date - ref_date).days
        already = list(ren.reminders_sent or [])
        for threshold in sorted(ren.reminder_days_before or [], reverse=True):
            if days_left <= int(threshold) and int(threshold) not in already:
                await notify_user(
                    db,
                    organization_id=organization_id,
                    recipient_user_id=contract.owner_user_id,
                    event_type="renewal_reminder",
                    title=f"Renewal Reminder ({days_left}d): {contract.contract_number}",
                    body=(
                        f"Contract '{contract.title}' has a renewal/notice date on "
                        f"{target_date.isoformat()}."
                    ),
                    entity_type="contract",
                    entity_id=contract.id,
                    action_url=f"/contracts/{contract.id}",
                )
                already.append(int(threshold))
                dispatched += 1
        if len(already) != len(ren.reminders_sent or []):
            ren.reminders_sent = already
            ren.status = "notified"
    await db.flush()
    return dispatched


@router.get("/renewals")
async def list_renewals(
    ctx: TenantContext = Depends(require_permission("renewals:renewal:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    from app.modules.contracts.service import _get_assigned_contract_ids, _is_drafter_user

    stmt = (
        select(ContractRenewal, Contract)
        .join(
            Contract,
            (Contract.id == ContractRenewal.contract_id)
            & (Contract.organization_id == ContractRenewal.organization_id),
        )
        .where(
            ContractRenewal.organization_id == ctx.organization_id,
            Contract.deleted_at.is_(None),
        )
    )
    if not await _is_drafter_user(db, ctx):
        assigned = await _get_assigned_contract_ids(db, ctx)
        if not assigned:
            return []
        stmt = stmt.where(Contract.id.in_(assigned))

    rows = (
        await db.execute(stmt.order_by(ContractRenewal.next_renewal_date.asc().nullslast()))
    ).all()
    return [
        {
            "id": str(r.id),
            "contract_id": str(c.id),
            "contract_number": c.contract_number,
            "contract_title": c.title,
            "renewal_type": r.renewal_type,
            "current_term_end": r.current_term_end.isoformat() if r.current_term_end else None,
            "next_renewal_date": r.next_renewal_date.isoformat() if r.next_renewal_date else None,
            "notice_deadline_date": (
                r.notice_deadline_date.isoformat() if r.notice_deadline_date else None
            ),
            "reminder_days_before": r.reminder_days_before,
            "reminders_sent": r.reminders_sent,
            "status": r.status,
        }
        for r, c in rows
    ]


@router.put("/contracts/{contract_id}/renewal-schedule")
async def upsert_renewal_schedule(
    contract_id: UUID,
    payload: RenewalScheduleInput,
    ctx: TenantContext = Depends(require_permission("renewals:renewal:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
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
        raise NotFoundError("Contract not found.")

    ren = (
        await db.execute(
            select(ContractRenewal).where(
                ContractRenewal.organization_id == ctx.organization_id,
                ContractRenewal.contract_id == contract_id,
            )
        )
    ).scalar_one_or_none()
    if not ren:
        ren = ContractRenewal(organization_id=ctx.organization_id, contract_id=contract_id)
        db.add(ren)

    ren.renewal_type = payload.renewal_type
    ren.current_term_end = payload.current_term_end
    ren.next_renewal_date = payload.next_renewal_date
    ren.notice_deadline_date = payload.notice_deadline_date
    ren.reminder_days_before = payload.reminder_days_before
    ren.notes = payload.notes

    contract.renewal_date = payload.next_renewal_date
    contract.auto_renew = payload.renewal_type == "auto"
    await db.commit()
    return {
        "id": str(ren.id),
        "contract_id": str(contract_id),
        "renewal_type": ren.renewal_type,
        "status": ren.status,
    }


@router.get("/obligations")
async def list_obligations(
    contract_id: UUID | None = None,
    status_filter: str | None = None,
    responsible_party: str | None = None,
    overdue_only: bool = False,
    q: str | None = None,
    ctx: TenantContext = Depends(require_permission("renewals:renewal:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    from app.modules.contracts.service import _get_assigned_contract_ids, _is_drafter_user

    stmt = (
        select(Obligation, Contract.contract_number, Contract.title)
        .join(
            Contract,
            (Contract.id == Obligation.contract_id)
            & (Contract.organization_id == Obligation.organization_id),
        )
        .where(
            Obligation.organization_id == ctx.organization_id,
            Contract.deleted_at.is_(None),
        )
    )
    if not await _is_drafter_user(db, ctx):
        assigned = await _get_assigned_contract_ids(db, ctx)
        if not assigned:
            return []
        stmt = stmt.where(Contract.id.in_(assigned))
    if contract_id:
        stmt = stmt.where(Obligation.contract_id == contract_id)
    if status_filter:
        stmt = stmt.where(Obligation.status == status_filter)
    if responsible_party:
        stmt = stmt.where(Obligation.responsible_party == responsible_party)
    if overdue_only:
        stmt = stmt.where(
            Obligation.due_date.is_not(None),
            Obligation.due_date < date.today(),
            Obligation.status.notin_(("completed", "waived")),
        )
    if q and q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(
            Obligation.title.ilike(like)
            | Contract.title.ilike(like)
            | Contract.contract_number.ilike(like)
        )
    rows = (await db.execute(stmt.order_by(Obligation.due_date.asc().nullslast()))).all()
    today = date.today()
    return [
        {
            "id": str(o.id),
            "contract_id": str(o.contract_id),
            "contract_number": cnum,
            "contract_title": ctitle,
            "title": o.title,
            "description": o.description,
            "obligation_type": o.obligation_type,
            "responsible_party": o.responsible_party,
            "assigned_to_user_id": (
                str(o.assigned_to_user_id) if o.assigned_to_user_id else None
            ),
            "due_date": o.due_date.isoformat() if o.due_date else None,
            "recurrence_rule": o.recurrence_rule,
            "status": o.status,
            "is_overdue": bool(
                o.due_date and o.due_date < today and o.status not in ("completed", "waived")
            ),
            "source_ai_extracted": o.source_ai_extracted,
            "source_citation": o.source_citation,
        }
        for o, cnum, ctitle in rows
    ]


@router.post("/contracts/{contract_id}/obligations", status_code=status.HTTP_201_CREATED)
async def create_obligation(
    contract_id: UUID,
    payload: ObligationCreateInput,
    ctx: TenantContext = Depends(require_permission("renewals:renewal:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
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
        raise NotFoundError("Contract not found.")

    obl = Obligation(
        organization_id=ctx.organization_id,
        contract_id=contract_id,
        title=payload.title.strip(),
        description=payload.description,
        obligation_type=payload.obligation_type,
        responsible_party=payload.responsible_party,
        assigned_to_user_id=payload.assigned_to_user_id,
        due_date=payload.due_date,
        recurrence_rule=payload.recurrence_rule,
    )
    db.add(obl)
    await db.commit()
    return {"id": str(obl.id), "title": obl.title, "status": obl.status}


@router.patch("/obligations/{obligation_id}")
async def update_obligation(
    obligation_id: UUID,
    payload: ObligationUpdateInput,
    ctx: TenantContext = Depends(require_permission("renewals:renewal:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    obl = (
        await db.execute(
            select(Obligation).where(
                Obligation.id == obligation_id,
                Obligation.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not obl:
        raise NotFoundError("Obligation not found.")
    for field in ("title", "description", "due_date", "status", "assigned_to_user_id"):
        val = getattr(payload, field)
        if val is not None:
            setattr(obl, field, val.strip() if isinstance(val, str) else val)
    await db.commit()
    return {"id": str(obl.id), "title": obl.title, "status": obl.status}


@router.post("/obligations/{obligation_id}/complete")
async def complete_obligation(
    obligation_id: UUID,
    payload: ObligationCompleteInput,
    ctx: TenantContext = Depends(require_permission("renewals:renewal:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    obl = (
        await db.execute(
            select(Obligation).where(
                Obligation.id == obligation_id,
                Obligation.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not obl:
        raise NotFoundError("Obligation not found.")

    if payload.document_id:
        doc = (
            await db.execute(
                select(Document).where(
                    Document.id == payload.document_id,
                    Document.organization_id == ctx.organization_id,
                    Document.deleted_at.is_(None),
                )
            )
        ).scalar_one_or_none()
        if not doc:
            raise NotFoundError("Evidence document not found.")
        db.add(
            ObligationEvidence(
                organization_id=ctx.organization_id,
                obligation_id=obl.id,
                document_id=doc.id,
                notes=payload.notes,
                submitted_by_user_id=ctx.user_id,
            )
        )

    obl.status = "completed"
    obl.completed_at = datetime.now(UTC)
    obl.completed_by_user_id = ctx.user_id
    await db.commit()
    return {"id": str(obl.id), "status": obl.status}
