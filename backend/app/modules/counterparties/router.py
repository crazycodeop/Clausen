from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import TenantContext
from app.core.pagination import PaginatedResponse
from app.modules.counterparties import service as cp_service
from app.modules.counterparties.schemas import (
    CounterpartyContactCreateRequest,
    CounterpartyContactItem,
    CounterpartyContactUpdateRequest,
    CounterpartyCreateRequest,
    CounterpartyItem,
    CounterpartyUpdateRequest,
    DuplicateCandidate,
    DuplicateCheckRequest,
)
from app.modules.rbac.deps import require_permission

router = APIRouter(prefix="/counterparties", tags=["Counterparty CRM"])


@router.get("", response_model=PaginatedResponse[CounterpartyItem])
async def list_counterparties(
    q: str | None = Query(default=None),
    organization_type: str | None = Query(default=None),
    country_code: str | None = Query(default=None),
    parent_counterparty_id: UUID | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    ctx: TenantContext = Depends(require_permission("counterparties:counterparty:read")),
    db: AsyncSession = Depends(get_db),
) -> PaginatedResponse[CounterpartyItem]:
    return await cp_service.list_counterparties(
        db,
        ctx=ctx,
        q=q,
        organization_type=organization_type,
        country_code=country_code,
        parent_counterparty_id=parent_counterparty_id,
        page=page,
        page_size=page_size,
    )


@router.post("/check-duplicates", response_model=list[DuplicateCandidate])
async def check_duplicates(
    payload: DuplicateCheckRequest,
    ctx: TenantContext = Depends(require_permission("counterparties:counterparty:read")),
    db: AsyncSession = Depends(get_db),
) -> list[DuplicateCandidate]:
    return await cp_service.check_duplicates(db, ctx=ctx, payload=payload)


@router.post("", response_model=CounterpartyItem, status_code=status.HTTP_201_CREATED)
async def create_counterparty(
    payload: CounterpartyCreateRequest,
    ctx: TenantContext = Depends(require_permission("counterparties:counterparty:write")),
    db: AsyncSession = Depends(get_db),
) -> CounterpartyItem:
    return await cp_service.create_counterparty(db, ctx=ctx, payload=payload)


@router.get("/{counterparty_id}", response_model=CounterpartyItem)
async def get_counterparty(
    counterparty_id: UUID,
    ctx: TenantContext = Depends(require_permission("counterparties:counterparty:read")),
    db: AsyncSession = Depends(get_db),
) -> CounterpartyItem:
    return await cp_service.get_counterparty(db, ctx=ctx, counterparty_id=counterparty_id)


@router.patch("/{counterparty_id}", response_model=CounterpartyItem)
async def update_counterparty(
    counterparty_id: UUID,
    payload: CounterpartyUpdateRequest,
    ctx: TenantContext = Depends(require_permission("counterparties:counterparty:write")),
    db: AsyncSession = Depends(get_db),
) -> CounterpartyItem:
    return await cp_service.update_counterparty(
        db, ctx=ctx, counterparty_id=counterparty_id, payload=payload
    )


@router.delete("/{counterparty_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_counterparty(
    counterparty_id: UUID,
    ctx: TenantContext = Depends(require_permission("counterparties:counterparty:delete")),
    db: AsyncSession = Depends(get_db),
) -> None:
    await cp_service.delete_counterparty(db, ctx=ctx, counterparty_id=counterparty_id)


@router.get("/{counterparty_id}/contracts")
async def list_counterparty_contracts(
    counterparty_id: UUID,
    ctx: TenantContext = Depends(require_permission("counterparties:counterparty:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    await cp_service.get_counterparty(db, ctx=ctx, counterparty_id=counterparty_id)
    from app.modules.contracts.models import Contract, ContractParty

    rows = (
        await db.execute(
            select(Contract, ContractParty.party_role)
            .join(
                ContractParty,
                (ContractParty.contract_id == Contract.id)
                & (ContractParty.organization_id == Contract.organization_id),
            )
            .where(
                Contract.organization_id == ctx.organization_id,
                Contract.deleted_at.is_(None),
                ContractParty.counterparty_id == counterparty_id,
            )
            .order_by(Contract.created_at.desc())
        )
    ).all()
    return [
        {
            "id": str(c.id),
            "contract_number": c.contract_number,
            "title": c.title,
            "party_role": role,
            "contract_value": float(c.contract_value) if c.contract_value is not None else None,
            "currency": c.currency,
            "expiry_date": c.expiry_date.isoformat() if c.expiry_date else None,
        }
        for c, role in rows
    ]


@router.get("/{counterparty_id}/contacts", response_model=list[CounterpartyContactItem])
async def list_contacts(
    counterparty_id: UUID,
    ctx: TenantContext = Depends(require_permission("counterparties:counterparty:read")),
    db: AsyncSession = Depends(get_db),
) -> list[CounterpartyContactItem]:
    return await cp_service.list_contacts(db, ctx=ctx, counterparty_id=counterparty_id)


@router.post(
    "/{counterparty_id}/contacts",
    response_model=CounterpartyContactItem,
    status_code=status.HTTP_201_CREATED,
)
async def create_contact(
    counterparty_id: UUID,
    payload: CounterpartyContactCreateRequest,
    ctx: TenantContext = Depends(require_permission("counterparties:counterparty:write")),
    db: AsyncSession = Depends(get_db),
) -> CounterpartyContactItem:
    return await cp_service.create_contact(
        db, ctx=ctx, counterparty_id=counterparty_id, payload=payload
    )


@router.patch(
    "/{counterparty_id}/contacts/{contact_id}",
    response_model=CounterpartyContactItem,
)
async def update_contact(
    counterparty_id: UUID,
    contact_id: UUID,
    payload: CounterpartyContactUpdateRequest,
    ctx: TenantContext = Depends(require_permission("counterparties:counterparty:write")),
    db: AsyncSession = Depends(get_db),
) -> CounterpartyContactItem:
    return await cp_service.update_contact(
        db,
        ctx=ctx,
        counterparty_id=counterparty_id,
        contact_id=contact_id,
        payload=payload,
    )


@router.delete(
    "/{counterparty_id}/contacts/{contact_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_contact(
    counterparty_id: UUID,
    contact_id: UUID,
    ctx: TenantContext = Depends(require_permission("counterparties:counterparty:write")),
    db: AsyncSession = Depends(get_db),
) -> None:
    await cp_service.delete_contact(
        db, ctx=ctx, counterparty_id=counterparty_id, contact_id=contact_id
    )
