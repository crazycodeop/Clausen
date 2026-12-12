from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.deps import TenantContext
from app.core.exceptions import AppError, AuthorizationError, NotFoundError
from app.core.security import generate_random_token, sha256_hex
from app.modules.collaboration.models import (
    ActionItem,
    ContractComment,
    ExternalCollaborationLink,
)
from app.modules.contracts.models import Contract
from app.modules.notifications.email import enqueue_and_send_email
from app.modules.notifications.service import notify_user
from app.modules.rbac.deps import require_permission

router = APIRouter(tags=["Collaboration & External Review"])


class ContractCommentCreate(BaseModel):
    body: str = Field(min_length=1, max_length=5000)
    parent_comment_id: UUID | None = None
    mentions: list[UUID] = Field(default_factory=list)
    is_internal: bool = True


class ContractCommentUpdate(BaseModel):
    body: str = Field(min_length=1, max_length=5000)


class ActionItemCreate(BaseModel):
    title: str = Field(min_length=2, max_length=255)
    description: str | None = None
    assigned_to_user_id: UUID | None = None
    due_date: datetime | None = None
    comment_id: UUID | None = None


class ActionItemUpdate(BaseModel):
    title: str | None = None
    status: str | None = Field(default=None, pattern="^(open|in_progress|completed|cancelled)$")
    assigned_to_user_id: UUID | None = None


class ExternalLinkCreate(BaseModel):
    recipient_email: EmailStr
    recipient_name: str = Field(min_length=2, max_length=200)
    document_version_id: UUID | None = None
    can_comment: bool = True
    can_download: bool = False
    expires_in_days: int = Field(default=7, ge=1, le=90)


class ExternalReviewCommentCreate(BaseModel):
    body: str = Field(min_length=1, max_length=5000)


async def _ensure_contract(db: AsyncSession, ctx: TenantContext, contract_id: UUID) -> Contract:
    c = (
        await db.execute(
            select(Contract).where(
                Contract.id == contract_id,
                Contract.organization_id == ctx.organization_id,
                Contract.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if not c:
        raise NotFoundError("Contract not found.")
    return c


@router.get("/contracts/{contract_id}/comments")
async def list_contract_comments(
    contract_id: UUID,
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    await _ensure_contract(db, ctx, contract_id)
    rows = (
        (
            await db.execute(
                select(ContractComment)
                .where(
                    ContractComment.organization_id == ctx.organization_id,
                    ContractComment.contract_id == contract_id,
                )
                .order_by(ContractComment.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": str(c.id),
            "parent_comment_id": str(c.parent_comment_id) if c.parent_comment_id else None,
            "author_user_id": str(c.author_user_id) if c.author_user_id else None,
            "external_participant_email": c.external_participant_email,
            "body": c.body,
            "mentions": c.mentions,
            "is_internal": c.is_internal,
            "status": c.status,
            "created_at": c.created_at.isoformat(),
        }
        for c in rows
    ]


@router.post("/contracts/{contract_id}/comments", status_code=status.HTTP_201_CREATED)
async def create_contract_comment(
    contract_id: UUID,
    payload: ContractCommentCreate,
    ctx: TenantContext = Depends(require_permission("collaboration:comment:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    contract = await _ensure_contract(db, ctx, contract_id)
    c = ContractComment(
        organization_id=ctx.organization_id,
        contract_id=contract_id,
        parent_comment_id=payload.parent_comment_id,
        author_user_id=ctx.user_id,
        body=payload.body.strip(),
        mentions=[str(m) for m in payload.mentions],
        is_internal=payload.is_internal,
    )
    db.add(c)
    await db.flush()

    for uid in payload.mentions:
        await notify_user(
            db,
            organization_id=ctx.organization_id,
            recipient_user_id=uid,
            event_type="comment_mention",
            title=f"Mentioned on {contract.contract_number}",
            body=f"{ctx.user.full_name}: {payload.body[:140]}",
            entity_type="contract",
            entity_id=contract.id,
            action_url=f"/contracts/{contract.id}",
        )

    await db.commit()
    return {
        "id": str(c.id),
        "body": c.body,
        "status": c.status,
        "created_at": c.created_at.isoformat(),
    }


@router.patch("/contracts/{contract_id}/comments/{comment_id}")
async def update_contract_comment(
    contract_id: UUID,
    comment_id: UUID,
    payload: ContractCommentUpdate,
    ctx: TenantContext = Depends(require_permission("collaboration:comment:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    c = (
        await db.execute(
            select(ContractComment).where(
                ContractComment.id == comment_id,
                ContractComment.contract_id == contract_id,
                ContractComment.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not c:
        raise NotFoundError("Comment not found.")
    c.body = payload.body.strip()
    await db.commit()
    return {"id": str(c.id), "body": c.body, "status": c.status}


@router.post("/contracts/{contract_id}/comments/{comment_id}/resolve")
async def resolve_contract_comment(
    contract_id: UUID,
    comment_id: UUID,
    ctx: TenantContext = Depends(require_permission("collaboration:comment:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    c = (
        await db.execute(
            select(ContractComment).where(
                ContractComment.id == comment_id,
                ContractComment.contract_id == contract_id,
                ContractComment.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not c:
        raise NotFoundError("Comment not found.")
    c.status = "resolved"
    await db.commit()
    return {"id": str(c.id), "status": c.status}


@router.get("/contracts/{contract_id}/action-items")
async def list_action_items(
    contract_id: UUID,
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    await _ensure_contract(db, ctx, contract_id)
    rows = (
        (
            await db.execute(
                select(ActionItem)
                .where(
                    ActionItem.organization_id == ctx.organization_id,
                    ActionItem.contract_id == contract_id,
                )
                .order_by(ActionItem.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": str(a.id),
            "title": a.title,
            "description": a.description,
            "status": a.status,
            "assigned_to_user_id": str(a.assigned_to_user_id) if a.assigned_to_user_id else None,
            "due_date": a.due_date.isoformat() if a.due_date else None,
            "created_at": a.created_at.isoformat(),
        }
        for a in rows
    ]


@router.post("/contracts/{contract_id}/action-items", status_code=status.HTTP_201_CREATED)
async def create_action_item(
    contract_id: UUID,
    payload: ActionItemCreate,
    ctx: TenantContext = Depends(require_permission("collaboration:comment:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    contract = await _ensure_contract(db, ctx, contract_id)
    item = ActionItem(
        organization_id=ctx.organization_id,
        contract_id=contract_id,
        comment_id=payload.comment_id,
        title=payload.title.strip(),
        description=payload.description,
        assigned_to_user_id=payload.assigned_to_user_id,
        due_date=payload.due_date,
        created_by_user_id=ctx.user_id,
    )
    db.add(item)
    await db.flush()
    if payload.assigned_to_user_id:
        await notify_user(
            db,
            organization_id=ctx.organization_id,
            recipient_user_id=payload.assigned_to_user_id,
            event_type="action_item_assigned",
            title=f"Action item assigned: {contract.contract_number}",
            body=item.title,
            entity_type="contract",
            entity_id=contract.id,
        )
    await db.commit()
    return {"id": str(item.id), "title": item.title, "status": item.status}


@router.patch("/contracts/{contract_id}/action-items/{item_id}")
async def update_action_item(
    contract_id: UUID,
    item_id: UUID,
    payload: ActionItemUpdate,
    ctx: TenantContext = Depends(require_permission("collaboration:comment:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    item = (
        await db.execute(
            select(ActionItem).where(
                ActionItem.id == item_id,
                ActionItem.contract_id == contract_id,
                ActionItem.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not item:
        raise NotFoundError("Action item not found.")
    if payload.title is not None:
        item.title = payload.title.strip()
    if payload.status is not None:
        item.status = payload.status
        if payload.status == "completed":
            item.completed_at = datetime.now(UTC)
    if payload.assigned_to_user_id is not None:
        item.assigned_to_user_id = payload.assigned_to_user_id
    await db.commit()
    return {"id": str(item.id), "title": item.title, "status": item.status}


@router.get("/contracts/{contract_id}/external-links")
async def list_external_links(
    contract_id: UUID,
    ctx: TenantContext = Depends(require_permission("collaboration:external:manage")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    await _ensure_contract(db, ctx, contract_id)
    rows = (
        (
            await db.execute(
                select(ExternalCollaborationLink)
                .where(
                    ExternalCollaborationLink.organization_id == ctx.organization_id,
                    ExternalCollaborationLink.contract_id == contract_id,
                )
                .order_by(ExternalCollaborationLink.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": str(lnk.id),
            "recipient_email": lnk.recipient_email,
            "recipient_name": lnk.recipient_name,
            "permissions": lnk.permissions,
            "expires_at": lnk.expires_at.isoformat(),
            "revoked_at": lnk.revoked_at.isoformat() if lnk.revoked_at else None,
        }
        for lnk in rows
    ]


@router.post("/contracts/{contract_id}/external-links", status_code=status.HTTP_201_CREATED)
async def create_external_link(
    contract_id: UUID,
    payload: ExternalLinkCreate,
    ctx: TenantContext = Depends(require_permission("collaboration:external:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    contract = await _ensure_contract(db, ctx, contract_id)
    raw_token = generate_random_token(32)
    link = ExternalCollaborationLink(
        organization_id=ctx.organization_id,
        contract_id=contract_id,
        document_version_id=payload.document_version_id,
        recipient_email=payload.recipient_email.lower(),
        recipient_name=payload.recipient_name.strip(),
        token_hash=sha256_hex(raw_token),
        permissions={"can_comment": payload.can_comment, "can_download": payload.can_download},
        expires_at=datetime.now(UTC) + timedelta(days=payload.expires_in_days),
        created_by_user_id=ctx.user_id,
    )
    db.add(link)
    await db.flush()

    review_url = f"{settings.frontend_url}/external-review/{raw_token}"
    await enqueue_and_send_email(
        db,
        recipient_email=link.recipient_email,
        subject=f"External Review Request: {contract.title}",
        template_key="external_review_invite",
        html_body=(
            f"<p>Hello {link.recipient_name},</p>"
            f"<p><a href='{review_url}'>Review Contract</a></p>"
        ),
        text_body=f"Review {contract.title}:\n{review_url}\n",
        organization_id=ctx.organization_id,
        aggregate_type="contract",
        aggregate_id=contract.id,
    )
    await db.commit()
    return {
        "id": str(link.id),
        "review_url": review_url,
        "token": raw_token,
        "expires_at": link.expires_at.isoformat(),
    }


@router.delete(
    "/contracts/{contract_id}/external-links/{link_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def revoke_external_link(
    contract_id: UUID,
    link_id: UUID,
    ctx: TenantContext = Depends(require_permission("collaboration:external:manage")),
    db: AsyncSession = Depends(get_db),
) -> None:
    link = (
        await db.execute(
            select(ExternalCollaborationLink).where(
                ExternalCollaborationLink.id == link_id,
                ExternalCollaborationLink.contract_id == contract_id,
                ExternalCollaborationLink.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not link:
        raise NotFoundError("External link not found.")
    link.revoked_at = datetime.now(UTC)
    await db.commit()


async def _load_external_link(db: AsyncSession, raw_token: str) -> ExternalCollaborationLink:
    now = datetime.now(UTC)
    link = (
        await db.execute(
            select(ExternalCollaborationLink).where(
                ExternalCollaborationLink.token_hash == sha256_hex(raw_token)
            )
        )
    ).scalar_one_or_none()
    if not link or link.revoked_at is not None or link.expires_at <= now:
        raise AppError("External review link is invalid or expired.", status_code=404)
    link.last_accessed_at = now
    return link


@router.get("/external-review/{token}")
async def get_external_review(token: str, db: AsyncSession = Depends(get_db)) -> dict:
    link = await _load_external_link(db, token)
    contract = await db.get(Contract, link.contract_id)
    if not contract or contract.deleted_at is not None:
        raise NotFoundError("Contract not found.")
    comments = (
        (
            await db.execute(
                select(ContractComment)
                .where(
                    ContractComment.organization_id == link.organization_id,
                    ContractComment.contract_id == link.contract_id,
                    ContractComment.is_internal.is_(False),
                )
                .order_by(ContractComment.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    await db.commit()
    return {
        "contract_number": contract.contract_number,
        "title": contract.title,
        "recipient_name": link.recipient_name,
        "permissions": link.permissions,
        "comments": [
            {
                "id": str(c.id),
                "author": c.external_participant_email or "Internal Team",
                "body": c.body,
                "created_at": c.created_at.isoformat(),
            }
            for c in comments
        ],
    }


@router.post("/external-review/{token}/comments", status_code=status.HTTP_201_CREATED)
async def post_external_review_comment(
    token: str,
    payload: ExternalReviewCommentCreate,
    db: AsyncSession = Depends(get_db),
) -> dict:
    link = await _load_external_link(db, token)
    if not (link.permissions or {}).get("can_comment", True):
        raise AuthorizationError("Commenting is disabled on this review link.")

    c = ContractComment(
        organization_id=link.organization_id,
        contract_id=link.contract_id,
        external_participant_email=link.recipient_email,
        body=payload.body.strip(),
        is_internal=False,
    )
    db.add(c)
    await db.commit()
    return {"id": str(c.id), "body": c.body, "created_at": c.created_at.isoformat()}
