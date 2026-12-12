from datetime import date
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import TenantContext
from app.core.exceptions import NotFoundError
from app.core.pagination import PaginatedResponse
from app.modules.contracts import service as contract_service
from app.modules.contracts.models import ContractContact, ContractParty, ContractRelationship
from app.modules.contracts.schemas import (
    CategoryCreateRequest,
    CategoryItem,
    CategoryUpdateRequest,
    ContractContactInput,
    ContractContactItem,
    ContractCreateRequest,
    ContractItem,
    ContractLifecycleActionRequest,
    ContractPartyInput,
    ContractPartyItem,
    ContractRelationshipInput,
    ContractRelationshipItem,
    ContractStatusHistoryItem,
    ContractTransitionRequest,
    ContractUpdateRequest,
    StatusCreateRequest,
    StatusItem,
    StatusReorderRequest,
    StatusUpdateRequest,
    TransitionRuleInput,
    TransitionRuleItem,
)
from app.modules.rbac.deps import require_permission

router = APIRouter(prefix="/contracts", tags=["Contracts & Flexible Lifecycle"])


@router.get("/categories", response_model=list[CategoryItem])
async def list_categories(
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> list[CategoryItem]:
    return await contract_service.list_categories(db, ctx=ctx)


@router.post("/categories", response_model=CategoryItem, status_code=status.HTTP_201_CREATED)
async def create_category(
    payload: CategoryCreateRequest,
    ctx: TenantContext = Depends(require_permission("contracts:lifecycle:manage")),
    db: AsyncSession = Depends(get_db),
) -> CategoryItem:
    return await contract_service.create_category(db, ctx=ctx, payload=payload)


@router.patch("/categories/{category_id}", response_model=CategoryItem)
async def update_category(
    category_id: UUID,
    payload: CategoryUpdateRequest,
    ctx: TenantContext = Depends(require_permission("contracts:lifecycle:manage")),
    db: AsyncSession = Depends(get_db),
) -> CategoryItem:
    return await contract_service.update_category(
        db, ctx=ctx, category_id=category_id, payload=payload
    )


@router.get("/statuses", response_model=list[StatusItem])
async def list_statuses(
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> list[StatusItem]:
    return await contract_service.list_statuses(db, ctx=ctx)


@router.post("/statuses", response_model=StatusItem, status_code=status.HTTP_201_CREATED)
async def create_status(
    payload: StatusCreateRequest,
    ctx: TenantContext = Depends(require_permission("contracts:lifecycle:manage")),
    db: AsyncSession = Depends(get_db),
) -> StatusItem:
    return await contract_service.create_status(db, ctx=ctx, payload=payload)


@router.patch("/statuses/{status_id}", response_model=StatusItem)
async def update_status(
    status_id: UUID,
    payload: StatusUpdateRequest,
    ctx: TenantContext = Depends(require_permission("contracts:lifecycle:manage")),
    db: AsyncSession = Depends(get_db),
) -> StatusItem:
    return await contract_service.update_status(db, ctx=ctx, status_id=status_id, payload=payload)


@router.put("/statuses/reorder", response_model=list[StatusItem])
async def reorder_statuses(
    payload: StatusReorderRequest,
    ctx: TenantContext = Depends(require_permission("contracts:lifecycle:manage")),
    db: AsyncSession = Depends(get_db),
) -> list[StatusItem]:
    return await contract_service.reorder_statuses(db, ctx=ctx, status_ids=payload.status_ids)


@router.get("/transitions", response_model=list[TransitionRuleItem])
async def list_transitions(
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> list[TransitionRuleItem]:
    return await contract_service.list_transitions(db, ctx=ctx)


@router.put("/transitions", response_model=list[TransitionRuleItem])
async def replace_transitions(
    payload: list[TransitionRuleInput],
    ctx: TenantContext = Depends(require_permission("contracts:lifecycle:manage")),
    db: AsyncSession = Depends(get_db),
) -> list[TransitionRuleItem]:
    return await contract_service.replace_transitions(db, ctx=ctx, rules=payload)


@router.get("", response_model=PaginatedResponse[ContractItem])
async def list_contracts(
    q: str | None = Query(default=None),
    status_id: UUID | None = Query(default=None),
    category_id: UUID | None = Query(default=None),
    owner_user_id: UUID | None = Query(default=None),
    department_id: UUID | None = Query(default=None),
    counterparty_id: UUID | None = Query(default=None),
    tag: str | None = Query(default=None),
    include_archived: bool = Query(default=False),
    expiry_before: date | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> PaginatedResponse[ContractItem]:
    return await contract_service.list_contracts(
        db,
        ctx=ctx,
        q=q,
        status_id=status_id,
        category_id=category_id,
        owner_user_id=owner_user_id,
        department_id=department_id,
        counterparty_id=counterparty_id,
        tag=tag,
        include_archived=include_archived,
        expiry_before=expiry_before,
        page=page,
        page_size=page_size,
    )


@router.post("", response_model=ContractItem, status_code=status.HTTP_201_CREATED)
async def create_contract(
    payload: ContractCreateRequest,
    ctx: TenantContext = Depends(require_permission("contracts:contract:write")),
    db: AsyncSession = Depends(get_db),
) -> ContractItem:
    return await contract_service.create_contract(db, ctx=ctx, payload=payload)


@router.get("/{contract_id}", response_model=ContractItem)
async def get_contract(
    contract_id: UUID,
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> ContractItem:
    return await contract_service.get_contract(db, ctx=ctx, contract_id=contract_id)


@router.patch("/{contract_id}", response_model=ContractItem)
async def update_contract(
    contract_id: UUID,
    payload: ContractUpdateRequest,
    ctx: TenantContext = Depends(require_permission("contracts:contract:write")),
    db: AsyncSession = Depends(get_db),
) -> ContractItem:
    return await contract_service.update_contract(
        db, ctx=ctx, contract_id=contract_id, payload=payload
    )


@router.delete("/{contract_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_contract(
    contract_id: UUID,
    ctx: TenantContext = Depends(require_permission("contracts:contract:delete")),
    db: AsyncSession = Depends(get_db),
) -> None:
    await contract_service.delete_contract(db, ctx=ctx, contract_id=contract_id)


@router.post(
    "/{contract_id}/duplicate", response_model=ContractItem, status_code=status.HTTP_201_CREATED
)
async def duplicate_contract(
    contract_id: UUID,
    ctx: TenantContext = Depends(require_permission("contracts:contract:write")),
    db: AsyncSession = Depends(get_db),
) -> ContractItem:
    return await contract_service.duplicate_contract(db, ctx=ctx, contract_id=contract_id)


@router.post("/{contract_id}/transition", response_model=ContractItem)
async def transition_contract(
    contract_id: UUID,
    payload: ContractTransitionRequest,
    ctx: TenantContext = Depends(require_permission("contracts:contract:transition")),
    db: AsyncSession = Depends(get_db),
) -> ContractItem:
    return await contract_service.transition_contract_status(
        db, ctx=ctx, contract_id=contract_id, payload=payload
    )


@router.get("/{contract_id}/status-history", response_model=list[ContractStatusHistoryItem])
async def get_status_history(
    contract_id: UUID,
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> list[ContractStatusHistoryItem]:
    return await contract_service.list_status_history(db, ctx=ctx, contract_id=contract_id)


@router.post(
    "/{contract_id}/parties", response_model=ContractPartyItem, status_code=status.HTTP_201_CREATED
)
async def add_party(
    contract_id: UUID,
    payload: ContractPartyInput,
    ctx: TenantContext = Depends(require_permission("contracts:contract:write")),
    db: AsyncSession = Depends(get_db),
) -> ContractPartyItem:
    contract = await contract_service._get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:write"
    )
    item = await contract_service.add_party_to_contract(
        db, ctx=ctx, contract=contract, payload=payload
    )
    await db.commit()
    return item


@router.delete("/{contract_id}/parties/{party_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_party(
    contract_id: UUID,
    party_id: UUID,
    ctx: TenantContext = Depends(require_permission("contracts:contract:write")),
    db: AsyncSession = Depends(get_db),
) -> None:
    await contract_service._get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:write"
    )
    res = await db.execute(
        delete(ContractParty).where(
            ContractParty.id == party_id,
            ContractParty.contract_id == contract_id,
            ContractParty.organization_id == ctx.organization_id,
        )
    )
    if res.rowcount == 0:
        raise NotFoundError("Contract party link not found.")
    await db.commit()


@router.post(
    "/{contract_id}/contacts",
    response_model=ContractContactItem,
    status_code=status.HTTP_201_CREATED,
)
async def add_contact(
    contract_id: UUID,
    payload: ContractContactInput,
    ctx: TenantContext = Depends(require_permission("contracts:contract:write")),
    db: AsyncSession = Depends(get_db),
) -> ContractContactItem:
    contract = await contract_service._get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:write"
    )
    item = await contract_service.add_contact_to_contract(
        db, ctx=ctx, contract=contract, payload=payload
    )
    await db.commit()
    return item


@router.delete("/{contract_id}/contacts/{link_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_contact(
    contract_id: UUID,
    link_id: UUID,
    ctx: TenantContext = Depends(require_permission("contracts:contract:write")),
    db: AsyncSession = Depends(get_db),
) -> None:
    await contract_service._get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:write"
    )
    res = await db.execute(
        delete(ContractContact).where(
            ContractContact.id == link_id,
            ContractContact.contract_id == contract_id,
            ContractContact.organization_id == ctx.organization_id,
        )
    )
    if res.rowcount == 0:
        raise NotFoundError("Contract contact link not found.")
    await db.commit()


@router.get("/{contract_id}/relationships", response_model=list[ContractRelationshipItem])
async def list_relationships(
    contract_id: UUID,
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> list[ContractRelationshipItem]:
    await contract_service._get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:read"
    )
    rows = (
        (
            await db.execute(
                select(ContractRelationship).where(
                    ContractRelationship.organization_id == ctx.organization_id,
                    (ContractRelationship.parent_contract_id == contract_id)
                    | (ContractRelationship.child_contract_id == contract_id),
                )
            )
        )
        .scalars()
        .all()
    )
    return [
        ContractRelationshipItem(
            id=r.id,
            parent_contract_id=r.parent_contract_id,
            child_contract_id=r.child_contract_id,
            relationship_type=r.relationship_type,
            notes=r.notes,
        )
        for r in rows
    ]


@router.post(
    "/{contract_id}/relationships",
    response_model=ContractRelationshipItem,
    status_code=status.HTTP_201_CREATED,
)
async def add_relationship(
    contract_id: UUID,
    payload: ContractRelationshipInput,
    ctx: TenantContext = Depends(require_permission("contracts:contract:write")),
    db: AsyncSession = Depends(get_db),
) -> ContractRelationshipItem:
    return await contract_service.add_relationship(
        db, ctx=ctx, contract_id=contract_id, payload=payload
    )


@router.delete("/{contract_id}/relationships/{rel_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_relationship(
    contract_id: UUID,
    rel_id: UUID,
    ctx: TenantContext = Depends(require_permission("contracts:contract:write")),
    db: AsyncSession = Depends(get_db),
) -> None:
    await contract_service._get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:write"
    )
    res = await db.execute(
        delete(ContractRelationship).where(
            ContractRelationship.id == rel_id,
            ContractRelationship.organization_id == ctx.organization_id,
        )
    )
    if res.rowcount == 0:
        raise NotFoundError("Relationship not found.")
    await db.commit()


@router.post(
    "/{contract_id}/renew", response_model=ContractItem, status_code=status.HTTP_201_CREATED
)
async def renew_contract(
    contract_id: UUID,
    payload: ContractLifecycleActionRequest,
    ctx: TenantContext = Depends(require_permission("contracts:contract:write")),
    db: AsyncSession = Depends(get_db),
) -> ContractItem:
    return await contract_service.renew_or_amend_contract(
        db, ctx=ctx, contract_id=contract_id, action_type="renewal", payload=payload
    )


@router.post(
    "/{contract_id}/amend", response_model=ContractItem, status_code=status.HTTP_201_CREATED
)
async def amend_contract(
    contract_id: UUID,
    payload: ContractLifecycleActionRequest,
    ctx: TenantContext = Depends(require_permission("contracts:contract:write")),
    db: AsyncSession = Depends(get_db),
) -> ContractItem:
    return await contract_service.renew_or_amend_contract(
        db, ctx=ctx, contract_id=contract_id, action_type="amendment", payload=payload
    )


@router.post("/{contract_id}/terminate", response_model=ContractItem)
async def terminate_contract(
    contract_id: UUID,
    payload: ContractLifecycleActionRequest,
    ctx: TenantContext = Depends(require_permission("contracts:contract:transition")),
    db: AsyncSession = Depends(get_db),
) -> ContractItem:
    return await contract_service.terminate_or_archive_contract(
        db,
        ctx=ctx,
        contract_id=contract_id,
        semantic_group="terminated",
        reason=payload.reason or "Terminated",
    )


@router.post("/{contract_id}/archive", response_model=ContractItem)
async def archive_contract(
    contract_id: UUID,
    payload: ContractLifecycleActionRequest,
    ctx: TenantContext = Depends(require_permission("contracts:contract:transition")),
    db: AsyncSession = Depends(get_db),
) -> ContractItem:
    return await contract_service.terminate_or_archive_contract(
        db,
        ctx=ctx,
        contract_id=contract_id,
        semantic_group="archived",
        reason=payload.reason or "Archived",
    )


@router.get("/{contract_id}/timeline")
async def get_timeline(
    contract_id: UUID,
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    return await contract_service.get_contract_timeline(db, ctx=ctx, contract_id=contract_id)
