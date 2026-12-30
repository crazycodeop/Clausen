from datetime import date
from uuid import UUID

from fastapi import APIRouter, Depends, File, Query, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import TenantContext
from app.core.exceptions import AppError, NotFoundError
from app.core.pagination import PaginatedResponse
from app.modules.audit.service import record_audit_log
from app.modules.auth.models import User
from app.modules.contracts import service as contract_service
from app.modules.contracts.models import (
    ClauseDeviation,
    Contract,
    ContractContact,
    ContractFollower,
    ContractParty,
    ContractRelationship,
)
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
from app.modules.notifications.service import notify_user
from app.modules.organizations.models import OrganizationMembership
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
        termination_date=payload.termination_date,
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


@router.get("/{contract_id}/relationships")
async def list_relationships(
    contract_id: UUID,
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    await contract_service._get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:read"
    )
    rows = (
        (
            await db.execute(
                select(ContractRelationship).where(
                    ContractRelationship.organization_id == ctx.organization_id,
                    or_(
                        ContractRelationship.parent_contract_id == contract_id,
                        ContractRelationship.child_contract_id == contract_id,
                    ),
                )
            )
        )
        .scalars()
        .all()
    )
    other_ids = {
        r.child_contract_id if r.parent_contract_id == contract_id else r.parent_contract_id
        for r in rows
    }
    others: dict[UUID, Contract] = {}
    if other_ids:
        c_rows = (await db.execute(select(Contract).where(Contract.id.in_(other_ids)))).scalars()
        others = {c.id: c for c in c_rows}
    out = []
    for r in rows:
        is_parent = r.parent_contract_id == contract_id
        other_id = r.child_contract_id if is_parent else r.parent_contract_id
        other = others.get(other_id)
        if not other:
            continue
        out.append(
            {
                "id": str(r.id),
                "direction": "child" if is_parent else "parent",
                "relationship_type": r.relationship_type,
                "notes": r.notes,
                "related_contract_id": str(other.id),
                "related_contract_number": other.contract_number,
                "related_contract_title": other.title,
            }
        )
    return out


class FollowerCreateRequest(BaseModel):
    user_id: UUID


@router.get("/{contract_id}/followers")
async def list_followers(
    contract_id: UUID,
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    await contract_service._get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:read"
    )
    rows = (
        await db.execute(
            select(ContractFollower, User)
            .join(User, User.id == ContractFollower.user_id)
            .where(
                ContractFollower.organization_id == ctx.organization_id,
                ContractFollower.contract_id == contract_id,
            )
            .order_by(ContractFollower.created_at.asc())
        )
    ).all()
    uid_set = {f.user_id for f, _ in rows}
    titles: dict[UUID, str | None] = {}
    if uid_set:
        t_rows = (
            await db.execute(
                select(OrganizationMembership.user_id, OrganizationMembership.job_title).where(
                    OrganizationMembership.organization_id == ctx.organization_id,
                    OrganizationMembership.user_id.in_(uid_set),
                )
            )
        ).all()
        titles = {uid: title for uid, title in t_rows}
    return [
        {
            "id": str(f.id),
            "user_id": str(u.id),
            "full_name": u.full_name,
            "email": u.email,
            "job_title": titles.get(u.id),
            "created_at": f.created_at.isoformat(),
        }
        for f, u in rows
    ]


@router.post("/{contract_id}/followers", status_code=status.HTTP_201_CREATED)
async def add_follower(
    contract_id: UUID,
    payload: FollowerCreateRequest,
    ctx: TenantContext = Depends(require_permission("contracts:contract:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    contract = await contract_service._get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:write"
    )
    existing = (
        await db.execute(
            select(ContractFollower).where(
                ContractFollower.organization_id == ctx.organization_id,
                ContractFollower.contract_id == contract_id,
                ContractFollower.user_id == payload.user_id,
            )
        )
    ).scalar_one_or_none()
    if existing:
        return {"id": str(existing.id), "user_id": str(existing.user_id)}
    follower = ContractFollower(
        organization_id=ctx.organization_id,
        contract_id=contract_id,
        user_id=payload.user_id,
        added_by_user_id=ctx.user_id,
    )
    db.add(follower)
    await db.flush()
    await notify_user(
        db,
        organization_id=ctx.organization_id,
        recipient_user_id=payload.user_id,
        event_type="contract_follower_added",
        title=f"Following contract: {contract.contract_number}",
        body=f"You were added as a follower on '{contract.title}'.",
        entity_type="contract",
        entity_id=contract.id,
        action_url=f"/contracts/{contract.id}",
    )
    await record_audit_log(
        db,
        action="contract.follower.added",
        resource_type="contract",
        resource_id=contract.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        after_state={"follower_user_id": str(payload.user_id)},
    )
    await db.commit()
    return {"id": str(follower.id), "user_id": str(follower.user_id)}


@router.delete("/{contract_id}/followers/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_follower(
    contract_id: UUID,
    user_id: UUID,
    ctx: TenantContext = Depends(require_permission("contracts:contract:write")),
    db: AsyncSession = Depends(get_db),
) -> None:
    await contract_service._get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:write"
    )
    res = await db.execute(
        delete(ContractFollower).where(
            ContractFollower.organization_id == ctx.organization_id,
            ContractFollower.contract_id == contract_id,
            ContractFollower.user_id == user_id,
        )
    )
    if res.rowcount == 0:
        raise NotFoundError("Follower not found.")
    await db.commit()


class ClauseDeviationCreateRequest(BaseModel):
    clause_title: str = Field(min_length=2, max_length=200)
    clause_reference: str | None = Field(default=None, max_length=100)
    standard_text: str | None = None
    proposed_text: str = Field(min_length=2)
    impact_summary: str | None = None
    severity: str = Field(default="medium", pattern="^(low|medium|high|critical)$")
    assigned_approver_user_id: UUID | None = None
    document_version_id: UUID | None = None


class ClauseDeviationDecisionRequest(BaseModel):
    decision: str = Field(pattern="^(approved|rejected)$")
    remarks: str | None = None


@router.get("/{contract_id}/deviations")
async def list_clause_deviations(
    contract_id: UUID,
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    await contract_service._get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:read"
    )
    rows = (
        (
            await db.execute(
                select(ClauseDeviation)
                .where(
                    ClauseDeviation.organization_id == ctx.organization_id,
                    ClauseDeviation.contract_id == contract_id,
                )
                .order_by(ClauseDeviation.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    uids: set[UUID] = set()
    for d in rows:
        uids.add(d.created_by_user_id)
        if d.assigned_approver_user_id:
            uids.add(d.assigned_approver_user_id)
        if d.decided_by_user_id:
            uids.add(d.decided_by_user_id)
    users_by_id: dict[UUID, User] = {}
    titles: dict[UUID, str | None] = {}
    if uids:
        u_rows = (await db.execute(select(User).where(User.id.in_(uids)))).scalars().all()
        users_by_id = {u.id: u for u in u_rows}
        t_rows = (
            await db.execute(
                select(OrganizationMembership.user_id, OrganizationMembership.job_title).where(
                    OrganizationMembership.organization_id == ctx.organization_id,
                    OrganizationMembership.user_id.in_(uids),
                )
            )
        ).all()
        titles = {uid: title for uid, title in t_rows}
    return [
        {
            "id": str(d.id),
            "contract_id": str(d.contract_id),
            "document_version_id": str(d.document_version_id) if d.document_version_id else None,
            "clause_title": d.clause_title,
            "clause_reference": d.clause_reference,
            "standard_text": d.standard_text,
            "proposed_text": d.proposed_text,
            "impact_summary": d.impact_summary,
            "severity": d.severity,
            "status": d.status,
            "assigned_approver_user_id": (
                str(d.assigned_approver_user_id) if d.assigned_approver_user_id else None
            ),
            "assigned_approver_name": (
                users_by_id[d.assigned_approver_user_id].full_name
                if d.assigned_approver_user_id in users_by_id
                else None
            ),
            "assigned_approver_job_title": titles.get(d.assigned_approver_user_id)
            if d.assigned_approver_user_id
            else None,
            "decision_remarks": d.decision_remarks,
            "decided_by_name": (
                users_by_id[d.decided_by_user_id].full_name
                if d.decided_by_user_id in users_by_id
                else None
            ),
            "decided_at": d.decided_at.isoformat() if d.decided_at else None,
            "created_by_name": (
                users_by_id[d.created_by_user_id].full_name
                if d.created_by_user_id in users_by_id
                else "User"
            ),
            "created_at": d.created_at.isoformat(),
        }
        for d in rows
    ]


@router.post("/{contract_id}/deviations", status_code=status.HTTP_201_CREATED)
async def create_clause_deviation(
    contract_id: UUID,
    payload: ClauseDeviationCreateRequest,
    ctx: TenantContext = Depends(require_permission("collaboration:comment:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    contract = await contract_service._get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:read"
    )
    dev = ClauseDeviation(
        organization_id=ctx.organization_id,
        contract_id=contract_id,
        document_version_id=payload.document_version_id,
        clause_title=payload.clause_title.strip(),
        clause_reference=payload.clause_reference.strip() if payload.clause_reference else None,
        standard_text=payload.standard_text,
        proposed_text=payload.proposed_text.strip(),
        impact_summary=payload.impact_summary,
        severity=payload.severity,
        status="pending_approval",
        assigned_approver_user_id=payload.assigned_approver_user_id,
        created_by_user_id=ctx.user_id,
    )
    db.add(dev)
    await db.flush()
    if payload.assigned_approver_user_id:
        await notify_user(
            db,
            organization_id=ctx.organization_id,
            recipient_user_id=payload.assigned_approver_user_id,
            event_type="clause_deviation_requested",
            title=f"Clause deviation review: {contract.contract_number}",
            body=f"{dev.clause_title} ({dev.severity}) on '{contract.title}'.",
            entity_type="contract",
            entity_id=contract.id,
            action_url=f"/contracts/{contract.id}",
        )
    await record_audit_log(
        db,
        action="clause.deviation.created",
        resource_type="clause_deviation",
        resource_id=dev.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        ip_address=ctx.ip_address,
        after_state={"clause_title": dev.clause_title, "severity": dev.severity},
        metadata={"contract_id": str(contract.id), "clause_title": dev.clause_title},
    )
    await db.commit()
    return {"id": str(dev.id), "status": dev.status}


@router.post("/{contract_id}/deviations/{deviation_id}/decide")
async def decide_clause_deviation(
    contract_id: UUID,
    deviation_id: UUID,
    payload: ClauseDeviationDecisionRequest,
    ctx: TenantContext = Depends(require_permission("workflows:approval:decide")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    from datetime import UTC, datetime

    clean_remarks = (payload.remarks or "").strip()
    if payload.decision == "rejected" and not clean_remarks:
        raise AppError(
            "Remarks are required when rejecting a clause deviation.",
            code="REMARKS_REQUIRED",
            status_code=422,
        )
    dev = (
        await db.execute(
            select(ClauseDeviation).where(
                ClauseDeviation.id == deviation_id,
                ClauseDeviation.contract_id == contract_id,
                ClauseDeviation.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not dev:
        raise NotFoundError("Clause deviation not found.")
    dev.status = payload.decision
    dev.decision_remarks = clean_remarks or None
    dev.decided_by_user_id = ctx.user_id
    dev.decided_at = datetime.now(UTC)
    if dev.created_by_user_id != ctx.user_id:
        await notify_user(
            db,
            organization_id=ctx.organization_id,
            recipient_user_id=dev.created_by_user_id,
            event_type=f"clause_deviation_{payload.decision}",
            title=f"Clause deviation {payload.decision}: {dev.clause_title}",
            body=clean_remarks or f"Decision recorded by {ctx.user.full_name}.",
            entity_type="contract",
            entity_id=contract_id,
            action_url=f"/contracts/{contract_id}",
        )
    await record_audit_log(
        db,
        action=f"clause.deviation.{payload.decision}",
        resource_type="clause_deviation",
        resource_id=dev.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        ip_address=ctx.ip_address,
        after_state={"status": dev.status, "clause_title": dev.clause_title},
        metadata={
            "contract_id": str(contract_id),
            "clause_title": dev.clause_title,
            "comments": clean_remarks or None,
        },
    )
    await db.commit()
    return {"id": str(dev.id), "status": dev.status, "decision_remarks": dev.decision_remarks}


class StopContractRequest(BaseModel):
    reason: str = Field(default="Contract stopped by drafter", max_length=2000)


@router.post("/{contract_id}/stop", response_model=ContractItem)
async def stop_contract(
    contract_id: UUID,
    payload: StopContractRequest,
    ctx: TenantContext = Depends(require_permission("contracts:contract:write")),
    db: AsyncSession = Depends(get_db),
) -> ContractItem:
    from datetime import UTC, datetime

    contract = await contract_service._get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:write"
    )
    contract.stopped_at = datetime.now(UTC)
    contract.stopped_by_user_id = ctx.user_id
    contract.stop_reason = payload.reason.strip() or "Stopped by drafter"
    await record_audit_log(
        db,
        action="contract.stopped",
        resource_type="contract",
        resource_id=contract.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        ip_address=ctx.ip_address,
        after_state={"stop_reason": contract.stop_reason},
    )
    await db.commit()
    await db.refresh(contract)
    return await contract_service._hydrate_contract_item(db, contract)


@router.post("/{contract_id}/stamp-paper/upload", status_code=status.HTTP_201_CREATED)
async def upload_stamp_paper(
    contract_id: UUID,
    file: UploadFile = File(...),
    ctx: TenantContext = Depends(require_permission("documents:document:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    from app.modules.documents import service as doc_service
    from app.modules.documents.stamp_builder import validate_stamp_paper_pdf

    contract = await contract_service._get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:write"
    )
    data = await file.read()
    page_count = validate_stamp_paper_pdf(data)
    safe_name = (file.filename or "stamp_paper.pdf").strip()
    if not safe_name.lower().endswith(".pdf"):
        safe_name = f"{safe_name}.pdf"

    doc, ver = await doc_service.create_system_document(
        db,
        ctx=ctx,
        title=f"Stamp Paper — {safe_name}",
        filename=safe_name,
        mime_type="application/pdf",
        data=data,
        document_type="stamp_paper",
        contract_id=contract.id,
        source_type="stamp_paper",
    )
    ver.page_count = page_count
    await record_audit_log(
        db,
        action="document.stamp_paper.uploaded",
        resource_type="document",
        resource_id=doc.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        ip_address=ctx.ip_address,
        after_state={"filename": safe_name, "page_count": page_count},
        metadata={"contract_id": str(contract.id)},
    )
    await db.flush()
    final_pdf_built = False
    final_pdf_page_count: int | None = None
    try:
        rebuilt = await rebuild_contract_final_pdf(
            db,
            organization_id=ctx.organization_id,
            contract=contract,
            actor_user_id=ctx.user_id,
            ip_address=ctx.ip_address,
            trigger="stamp_paper_uploaded",
        )
        final_pdf_built = True
        final_pdf_page_count = rebuilt.get("page_count")
    except AppError:
        # No main agreement attached yet — stamp paper is stored and will be prepended
        # automatically as soon as the agreement PDF is built, previewed, signed, or downloaded.
        pass
    await db.commit()
    return {
        "document_id": str(doc.id),
        "version_id": str(ver.id),
        "filename": safe_name,
        "page_count": page_count,
        "final_pdf_built": final_pdf_built,
        "final_pdf_page_count": final_pdf_page_count,
    }


class AppendicesUpdatePayload(BaseModel):
    document_ids: list[UUID] = Field(default_factory=list)
    authoritative_merged_pdf: bool = False


async def rebuild_contract_final_pdf(
    db: AsyncSession,
    *,
    organization_id: UUID,
    contract: Contract,
    actor_user_id: UUID,
    ip_address: str | None = None,
    trigger: str = "manual",
) -> dict:
    """Build final PDF: [Stamp paper PDF] + [Main agreement] + [Ordered appendices] + [Stamps].

    Supporting documents NOT explicitly registered in `contract_appendices` are excluded.
    When `contract.final_pdf_document_id` already exists, appends a new immutable version to it.
    """
    import asyncio

    from app.core.deps import TenantContext
    from app.modules.auth.models import User
    from app.modules.documents import service as doc_service
    from app.modules.documents.models import ContractAppendix, Document, DocumentVersion
    from app.modules.documents.stamp_builder import (
        build_final_agreement_pdf,
        validate_stamp_paper_pdf,
    )
    from app.modules.organizations.models import Organization, OrganizationMembership

    docs = (
        (
            await db.execute(
                select(Document)
                .where(
                    Document.organization_id == organization_id,
                    Document.contract_id == contract.id,
                    Document.deleted_at.is_(None),
                )
                .order_by(Document.updated_at.desc())
            )
        )
        .scalars()
        .all()
    )
    docs_by_id = {d.id: d for d in docs}
    main_doc = next((d for d in docs if d.id == contract.primary_document_id), None) or next(
        (d for d in docs if d.document_type == "contract_draft"), None
    )
    if not main_doc or not main_doc.current_version_id:
        raise AppError("Attach a main agreement document before building the final PDF.")

    main_ver = await db.get(DocumentVersion, main_doc.current_version_id)
    if not main_ver:
        raise AppError("Main agreement version missing.")
    main_bytes = await asyncio.to_thread(
        doc_service._read_s3_object, main_ver.storage_bucket, main_ver.storage_key
    )

    stamp_doc = next((d for d in docs if d.document_type == "stamp_paper"), None)
    stamp_bytes = None
    if stamp_doc and stamp_doc.current_version_id:
        sv = await db.get(DocumentVersion, stamp_doc.current_version_id)
        if sv:
            stamp_bytes = await asyncio.to_thread(
                doc_service._read_s3_object, sv.storage_bucket, sv.storage_key
            )

    appendix_rows = (
        (
            await db.execute(
                select(ContractAppendix)
                .where(
                    ContractAppendix.organization_id == organization_id,
                    ContractAppendix.contract_id == contract.id,
                    ContractAppendix.include_in_merge.is_(True),
                )
                .order_by(ContractAppendix.sort_order.asc(), ContractAppendix.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    appendix_pdfs: list[bytes] = []
    for arow in appendix_rows:
        adoc = docs_by_id.get(arow.document_id)
        if not adoc or not adoc.current_version_id:
            continue
        aver = await db.get(DocumentVersion, adoc.current_version_id)
        if not aver or aver.mime_type != "application/pdf":
            continue
        abytes = await asyncio.to_thread(
            doc_service._read_s3_object, aver.storage_bucket, aver.storage_key
        )
        if abytes.startswith(b"%PDF-"):
            appendix_pdfs.append(abytes)

    from app.modules.documents.pdf_render import ensure_version_rendered_pdf

    canonical_pdf = await ensure_version_rendered_pdf(db, main_ver, force=False)
    effective_main_bytes = canonical_pdf if canonical_pdf is not None else main_bytes
    effective_main_mime = "application/pdf" if canonical_pdf is not None else main_ver.mime_type

    final_pdf = await asyncio.to_thread(
        build_final_agreement_pdf,
        title=contract.title,
        contract_number=contract.contract_number,
        main_bytes=effective_main_bytes,
        main_mime=effective_main_mime,
        main_filename=main_ver.original_filename,
        main_extracted_text=main_ver.extracted_text or "",
        stamp_paper_bytes=stamp_bytes,
        appendix_pdfs=appendix_pdfs,
    )

    user = await db.get(User, actor_user_id)
    org = await db.get(Organization, organization_id)
    mem = (
        await db.execute(
            select(OrganizationMembership)
            .where(
                OrganizationMembership.organization_id == organization_id,
                OrganizationMembership.user_id == actor_user_id,
            )
            .limit(1)
        )
    ).scalar_one_or_none()
    if not user or not org or not mem:
        raise AppError("Unable to resolve actor context for PDF build.")

    sys_ctx = TenantContext(
        user_id=user.id,
        organization_id=org.id,
        membership_id=mem.id,
        session_id=UUID(int=0),
        is_owner=bool(mem.is_owner),
        user=user,
        organization=org,
        membership=mem,
        ip_address=ip_address,
        user_agent="final-agreement-builder",
        request_id=None,
    )

    existing_doc_id = (
        contract.final_pdf_document_id
        if contract.final_pdf_document_id in docs_by_id
        else None
    )
    out_doc, out_ver = await doc_service.create_system_document(
        db,
        ctx=sys_ctx,
        title=f"{contract.title} — Final Agreement",
        filename=f"{contract.contract_number}_final.pdf",
        mime_type="application/pdf",
        data=final_pdf,
        document_type="executed_contract",
        contract_id=contract.id,
        source_type="final_build",
        existing_document_id=existing_doc_id,
    )
    out_ver.page_count = validate_stamp_paper_pdf(final_pdf)
    contract.final_pdf_document_id = out_doc.id
    await record_audit_log(
        db,
        action="document.final_agreement.built",
        resource_type="document",
        resource_id=out_doc.id,
        organization_id=organization_id,
        actor_user_id=actor_user_id,
        ip_address=ip_address,
        after_state={
            "has_stamp_paper": bool(stamp_bytes),
            "appendix_count": len(appendix_pdfs),
            "page_count": out_ver.page_count,
            "version_number": out_ver.version_number,
            "trigger": trigger,
        },
        metadata={"contract_id": str(contract.id)},
    )
    return {
        "document_id": str(out_doc.id),
        "version_id": str(out_ver.id),
        "version_number": out_ver.version_number,
        "page_count": out_ver.page_count,
        "has_stamp_paper": bool(stamp_bytes),
        "appendix_count": len(appendix_pdfs),
        "authoritative_merged_pdf": bool(contract.authoritative_merged_pdf),
    }


@router.get("/{contract_id}/download-pdf")
async def download_contract_agreement_pdf(
    contract_id: UUID,
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
):
    """Stream the latest agreement as a formatted PDF.

    Combines Stamp Paper, DOCX converted via LibreOffice, and ordered appendices.
    Never creates spurious document versions on download.
    """
    import asyncio
    import re

    from fastapi.responses import Response

    from app.modules.documents import service as doc_service
    from app.modules.documents.models import ContractAppendix, Document, DocumentVersion
    from app.modules.documents.pdf_render import ensure_version_rendered_pdf
    from app.modules.documents.stamp_builder import build_final_agreement_pdf

    contract = await contract_service._get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:read"
    )
    # If an active or completed signature request already has a signed PDF from DocuSign
    # (partially signed or fully executed), stream THAT exact PDF so signatures are ALWAYS
    # included in Download Agreement (PDF)!
    from app.modules.signatures.models import SignatureRequest

    signed_req = (
        await db.execute(
            select(SignatureRequest)
            .where(
                SignatureRequest.organization_id == ctx.organization_id,
                SignatureRequest.contract_id == contract.id,
                SignatureRequest.status.in_(("partially_signed", "completed")),
                SignatureRequest.signed_document_version_id.is_not(None),
            )
            .order_by(SignatureRequest.updated_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if signed_req and signed_req.signed_document_version_id:
        sver = await db.get(DocumentVersion, signed_req.signed_document_version_id)
        if sver:
            signed_bytes = await asyncio.to_thread(
                doc_service._read_s3_object, sver.storage_bucket, sver.storage_key
            )
            if signed_bytes.startswith(b"%PDF-"):
                safe_base = (
                    re.sub(r"[^A-Za-z0-9._-]+", "_", contract.title).strip("_")
                    or contract.contract_number
                )
                suffix = (
                    "_executed" if signed_req.status == "completed" else "_partially_signed"
                )
                return Response(
                    content=signed_bytes,
                    media_type="application/pdf",
                    headers={
                        "Content-Disposition": f'attachment; filename="{safe_base}{suffix}.pdf"'
                    },
                )
    docs = (
        (
            await db.execute(
                select(Document)
                .where(
                    Document.organization_id == ctx.organization_id,
                    Document.contract_id == contract.id,
                    Document.deleted_at.is_(None),
                )
                .order_by(Document.updated_at.desc())
            )
        )
        .scalars()
        .all()
    )
    docs_by_id = {d.id: d for d in docs}
    main_doc = next((d for d in docs if d.id == contract.primary_document_id), None) or next(
        (d for d in docs if d.document_type == "contract_draft"), None
    )
    if not main_doc or not main_doc.current_version_id:
        raise AppError("No main agreement document attached to this contract.", status_code=404)

    main_ver = await db.get(DocumentVersion, main_doc.current_version_id)
    if not main_ver:
        raise AppError("Main agreement version not found.", status_code=404)

    canonical_pdf = await ensure_version_rendered_pdf(db, main_ver, force=False)
    if canonical_pdf is not None:
        main_bytes = canonical_pdf
        main_mime = "application/pdf"
    else:
        main_bytes = await asyncio.to_thread(
            doc_service._read_s3_object, main_ver.storage_bucket, main_ver.storage_key
        )
        main_mime = main_ver.mime_type

    stamp_doc = next((d for d in docs if d.document_type == "stamp_paper"), None)
    stamp_bytes = None
    if stamp_doc and stamp_doc.current_version_id:
        sv = await db.get(DocumentVersion, stamp_doc.current_version_id)
        if sv:
            stamp_bytes = await asyncio.to_thread(
                doc_service._read_s3_object, sv.storage_bucket, sv.storage_key
            )

    appendix_rows = (
        (
            await db.execute(
                select(ContractAppendix)
                .where(
                    ContractAppendix.organization_id == ctx.organization_id,
                    ContractAppendix.contract_id == contract.id,
                    ContractAppendix.include_in_merge.is_(True),
                )
                .order_by(ContractAppendix.sort_order.asc(), ContractAppendix.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    appendix_pdfs: list[bytes] = []
    for arow in appendix_rows:
        adoc = docs_by_id.get(arow.document_id)
        if not adoc or not adoc.current_version_id:
            continue
        aver = await db.get(DocumentVersion, adoc.current_version_id)
        if not aver or aver.mime_type != "application/pdf":
            continue
        abytes = await asyncio.to_thread(
            doc_service._read_s3_object, aver.storage_bucket, aver.storage_key
        )
        if abytes.startswith(b"%PDF-"):
            appendix_pdfs.append(abytes)

    pdf_bytes = await asyncio.to_thread(
        build_final_agreement_pdf,
        title=contract.title,
        contract_number=contract.contract_number,
        main_bytes=main_bytes,
        main_mime=main_mime,
        main_filename=main_ver.original_filename,
        main_extracted_text=main_ver.extracted_text or "",
        stamp_paper_bytes=stamp_bytes,
        appendix_pdfs=appendix_pdfs,
    )

    safe_base = (
        re.sub(r"[^A-Za-z0-9._-]+", "_", contract.title).strip("_")
        or contract.contract_number
    )
    filename = f"{safe_base}.pdf"

    await record_audit_log(
        db,
        action="document.version.downloaded",
        resource_type="document",
        resource_id=main_doc.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        ip_address=ctx.ip_address,
        after_state={"format": "pdf", "version_number": main_ver.version_number},
        metadata={"contract_id": str(contract.id), "version_number": main_ver.version_number},
    )
    await db.commit()

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/{contract_id}/execution-summary")
async def get_contract_execution_summary(
    contract_id: UUID,
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    """Return non-secret execution / signing status for authorized contract participants.

    Avoids exposing raw signing tokens, webhook secrets, or provider configs so
    reviewers, approvers, and internal signatories can see live stage and logs
    without requiring broad `signatures:signature:read`.
    """
    from app.modules.signatures.models import SignatureParticipant, SignatureRequest

    contract = await contract_service._get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:read"
    )
    reqs = (
        (
            await db.execute(
                select(SignatureRequest)
                .where(
                    SignatureRequest.organization_id == ctx.organization_id,
                    SignatureRequest.contract_id == contract.id,
                    SignatureRequest.status != "cancelled",
                )
                .order_by(SignatureRequest.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    out: list[dict] = []
    for req in reqs:
        parts = (
            (
                await db.execute(
                    select(SignatureParticipant)
                    .where(
                        SignatureParticipant.organization_id == ctx.organization_id,
                        SignatureParticipant.signature_request_id == req.id,
                    )
                    .order_by(SignatureParticipant.routing_order.asc())
                )
            )
            .scalars()
            .all()
        )
        out.append(
            {
                "id": str(req.id),
                "title": req.title,
                "status": req.status,
                "signing_order": req.signing_order,
                "created_at": req.created_at.isoformat(),
                "completed_at": req.completed_at.isoformat() if req.completed_at else None,
                "participants": [
                    {
                        "id": str(p.id),
                        "name": p.name,
                        "email": p.email,
                        "participant_type": p.participant_type,
                        "routing_order": p.routing_order,
                        "status": p.status,
                        "signed_at": p.signed_at.isoformat() if p.signed_at else None,
                        "decline_reason": p.decline_reason,
                    }
                    for p in parts
                ],
            }
        )
    return out


@router.get("/{contract_id}/appendices")
async def get_contract_appendices(
    contract_id: UUID,
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    from app.modules.documents.models import ContractAppendix, Document

    contract = await contract_service._get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:read"
    )
    rows = (
        await db.execute(
            select(ContractAppendix, Document)
            .join(
                Document,
                (Document.id == ContractAppendix.document_id)
                & (Document.organization_id == ContractAppendix.organization_id),
            )
            .where(
                ContractAppendix.organization_id == ctx.organization_id,
                ContractAppendix.contract_id == contract.id,
                Document.deleted_at.is_(None),
            )
            .order_by(ContractAppendix.sort_order.asc(), ContractAppendix.created_at.asc())
        )
    ).all()
    return {
        "contract_id": str(contract.id),
        "authoritative_merged_pdf": bool(contract.authoritative_merged_pdf),
        "final_pdf_document_id": str(contract.final_pdf_document_id)
        if contract.final_pdf_document_id
        else None,
        "appendices": [
            {
                "id": str(ar.id),
                "document_id": str(doc.id),
                "title": doc.title,
                "document_type": doc.document_type,
                "current_version_number": doc.current_version_number,
                "sort_order": ar.sort_order,
                "include_in_merge": bool(ar.include_in_merge),
            }
            for ar, doc in rows
        ],
    }


@router.put("/{contract_id}/appendices")
async def update_contract_appendices(
    contract_id: UUID,
    payload: AppendicesUpdatePayload,
    ctx: TenantContext = Depends(require_permission("documents:document:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    from sqlalchemy import delete

    from app.modules.documents.models import ContractAppendix, Document

    contract = await contract_service._get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:write"
    )
    unique_ids = list(dict.fromkeys(payload.document_ids))
    if unique_ids:
        valid_docs = set(
            (
                await db.execute(
                    select(Document.id).where(
                        Document.organization_id == ctx.organization_id,
                        Document.contract_id == contract.id,
                        Document.id.in_(unique_ids),
                        Document.deleted_at.is_(None),
                    )
                )
            )
            .scalars()
            .all()
        )
        missing = [str(d) for d in unique_ids if d not in valid_docs]
        if missing:
            raise NotFoundError(f"Appendix document(s) not found on this contract: {missing}")

    await db.execute(
        delete(ContractAppendix).where(
            ContractAppendix.organization_id == ctx.organization_id,
            ContractAppendix.contract_id == contract.id,
        )
    )
    for idx, doc_id in enumerate(unique_ids):
        db.add(
            ContractAppendix(
                organization_id=ctx.organization_id,
                contract_id=contract.id,
                document_id=doc_id,
                sort_order=idx,
                include_in_merge=True,
                created_by_user_id=ctx.user_id,
            )
        )
    contract.authoritative_merged_pdf = payload.authoritative_merged_pdf
    await record_audit_log(
        db,
        action="contract.appendices.updated",
        resource_type="contract",
        resource_id=contract.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        ip_address=ctx.ip_address,
        after_state={
            "appendix_document_ids": [str(d) for d in unique_ids],
            "authoritative_merged_pdf": payload.authoritative_merged_pdf,
        },
    )
    await db.commit()
    return await get_contract_appendices(contract_id=contract_id, ctx=ctx, db=db)


@router.post("/{contract_id}/final-agreement/build", status_code=status.HTTP_201_CREATED)
async def build_final_agreement(
    contract_id: UUID,
    ctx: TenantContext = Depends(require_permission("documents:document:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    contract = await contract_service._get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:read"
    )
    result = await rebuild_contract_final_pdf(
        db,
        organization_id=ctx.organization_id,
        contract=contract,
        actor_user_id=ctx.user_id,
        ip_address=ctx.ip_address,
        trigger="manual",
    )
    await db.commit()
    return result
