import contextlib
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
from app.modules.auth.models import User
from app.modules.collaboration.models import (
    ContractComment,
    ContractNote,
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
    visibility: str | None = Field(default=None, pattern="^(internal|external|document_comment)$")
    document_id: UUID | None = None
    document_version_id: UUID | None = None
    page_number: int | None = Field(default=None, ge=1)
    anchor_text: str | None = Field(default=None, max_length=2000)


class ContractCommentUpdate(BaseModel):
    body: str = Field(min_length=1, max_length=5000)


class ContractCommentReact(BaseModel):
    emoji: str = Field(min_length=1, max_length=16)


class ContractCommentsMarkRead(BaseModel):
    visibility: str | None = Field(default=None, pattern="^(internal|external|document_comment)$")
    comment_ids: list[UUID] = Field(default_factory=list)


class ContractNoteCreate(BaseModel):
    title: str | None = Field(default=None, max_length=200)
    body: str = Field(min_length=1, max_length=10000)


class ContractNoteUpdate(BaseModel):
    title: str | None = Field(default=None, max_length=200)
    body: str | None = Field(default=None, min_length=1, max_length=10000)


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


async def _ensure_contract_access(
    db: AsyncSession, ctx: TenantContext, contract_id: UUID
) -> Contract:
    from app.modules.contracts.service import _get_assigned_contract_ids, _is_drafter_user

    contract = await _ensure_contract(db, ctx, contract_id)
    if not await _is_drafter_user(db, ctx):
        assigned = await _get_assigned_contract_ids(db, ctx)
        if contract.id not in assigned:
            raise AuthorizationError("You do not have access to this contract.")
    return contract


@router.get("/contracts/{contract_id}/comments")
async def list_contract_comments(
    contract_id: UUID,
    visibility: str | None = None,
    version_id: UUID | None = None,
    q: str | None = None,
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    from app.modules.contracts.service import _get_assigned_contract_ids, _is_drafter_user

    contract = await _ensure_contract(db, ctx, contract_id)
    if not await _is_drafter_user(db, ctx):
        assigned = await _get_assigned_contract_ids(db, ctx)
        if contract.id not in assigned:
            raise AuthorizationError("You do not have access to this contract's discussions.")

    stmt = select(ContractComment).where(
        ContractComment.organization_id == ctx.organization_id,
        ContractComment.contract_id == contract_id,
        ContractComment.deleted_at.is_(None),
    )
    if visibility in ("internal", "external", "document_comment"):
        stmt = stmt.where(ContractComment.visibility == visibility)
    if version_id:
        stmt = stmt.where(ContractComment.document_version_id == version_id)
    if q and q.strip():
        stmt = stmt.where(ContractComment.body.ilike(f"%{q.strip()}%"))

    rows = (await db.execute(stmt.order_by(ContractComment.created_at.asc()))).scalars().all()

    # Gather all user IDs needed for names (authors, pinners, readers, reactors, mentions)
    user_ids: set[UUID] = set()
    parent_ids: set[UUID] = set()
    for c in rows:
        if c.author_user_id:
            user_ids.add(c.author_user_id)
        if c.pinned_by_user_id:
            user_ids.add(c.pinned_by_user_id)
        if c.parent_comment_id:
            parent_ids.add(c.parent_comment_id)
        for uid_str in (c.read_by or {}):
            with contextlib.suppress(ValueError):
                user_ids.add(UUID(str(uid_str)))
        for uid_list in (c.reactions or {}).values():
            for uid_str in uid_list or []:
                with contextlib.suppress(ValueError):
                    user_ids.add(UUID(str(uid_str)))
        for uid_str in (c.mentions or []):
            with contextlib.suppress(ValueError):
                user_ids.add(UUID(str(uid_str)))

    rows_by_id = {c.id: c for c in rows}
    missing_parent_ids = [pid for pid in parent_ids if pid not in rows_by_id]
    parents_by_id: dict[UUID, ContractComment] = dict(rows_by_id)
    if missing_parent_ids:
        prows = (
            await db.execute(
                select(ContractComment).where(
                    ContractComment.id.in_(missing_parent_ids),
                    ContractComment.organization_id == ctx.organization_id,
                    ContractComment.contract_id == contract_id,
                )
            )
        ).scalars().all()
        for p in prows:
            parents_by_id[p.id] = p
            if p.author_user_id:
                user_ids.add(p.author_user_id)

    users_by_id: dict[UUID, str] = {}
    if user_ids:
        urows = (
            await db.execute(select(User.id, User.full_name).where(User.id.in_(user_ids)))
        ).all()
        users_by_id = {uid: name for uid, name in urows}

    def _display_author(comment: ContractComment) -> str:
        if comment.author_user_id:
            return users_by_id.get(comment.author_user_id, "Team Member")
        return comment.external_participant_email or "External Party"

    def _build_parent_preview(parent_id: UUID | None) -> dict | None:
        if not parent_id:
            return None
        p = parents_by_id.get(parent_id)
        if not p:
            return None
        is_deleted = p.deleted_at is not None
        snippet = "Message deleted" if is_deleted else (p.body or "")[:140]
        return {
            "id": str(p.id),
            "author_name": _display_author(p),
            "body_snippet": snippet,
            "deleted": is_deleted,
        }

    def _build_read_by(comment: ContractComment) -> list[dict]:
        raw = comment.read_by or {}
        entries = []
        for uid_str, ts in raw.items():
            try:
                uid_obj = UUID(str(uid_str))
            except ValueError:
                continue
            entries.append(
                {
                    "user_id": str(uid_obj),
                    "name": users_by_id.get(uid_obj, "Team Member"),
                    "read_at": ts,
                }
            )
        entries.sort(key=lambda x: str(x.get("read_at") or ""))
        return entries

    def _build_reaction_details(comment: ContractComment) -> dict[str, list[dict]]:
        out: dict[str, list[dict]] = {}
        for emoji, uid_list in (comment.reactions or {}).items():
            details = []
            for uid_str in uid_list or []:
                try:
                    uid_obj = UUID(str(uid_str))
                    name = users_by_id.get(uid_obj, "Team Member")
                except ValueError:
                    name = "Team Member"
                details.append({"user_id": str(uid_str), "name": name})
            if details:
                out[emoji] = details
        return out

    return [
        {
            "id": str(c.id),
            "parent_comment_id": str(c.parent_comment_id) if c.parent_comment_id else None,
            "parent_preview": _build_parent_preview(c.parent_comment_id),
            "author_user_id": str(c.author_user_id) if c.author_user_id else None,
            "author_name": _display_author(c),
            "external_participant_email": c.external_participant_email,
            "body": c.body,
            "mentions": c.mentions or [],
            "is_internal": c.is_internal,
            "visibility": c.visibility,
            "document_id": str(c.document_id) if c.document_id else None,
            "document_version_id": (
                str(c.document_version_id) if c.document_version_id else None
            ),
            "page_number": c.page_number,
            "anchor_text": c.anchor_text,
            "reactions": c.reactions or {},
            "reaction_details": _build_reaction_details(c),
            "read_by": _build_read_by(c),
            "pinned_at": c.pinned_at.isoformat() if c.pinned_at else None,
            "pinned_by_user_id": (
                str(c.pinned_by_user_id) if c.pinned_by_user_id else None
            ),
            "pinned_by_name": (
                users_by_id.get(c.pinned_by_user_id) if c.pinned_by_user_id else None
            ),
            "attachments": c.attachments or [],
            "edited_at": c.edited_at.isoformat() if c.edited_at else None,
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
    contract = await _ensure_contract_access(db, ctx, contract_id)
    vis = payload.visibility or ("internal" if payload.is_internal else "external")
    now_iso = datetime.now(UTC).isoformat()
    unique_mentions = list(dict.fromkeys(str(m) for m in payload.mentions))
    c = ContractComment(
        organization_id=ctx.organization_id,
        contract_id=contract_id,
        parent_comment_id=payload.parent_comment_id,
        author_user_id=ctx.user_id,
        body=payload.body.strip(),
        mentions=unique_mentions,
        read_by={str(ctx.user_id): now_iso},
        is_internal=(vis != "external"),
        visibility=vis,
        document_id=payload.document_id,
        document_version_id=payload.document_version_id,
        page_number=payload.page_number,
        anchor_text=payload.anchor_text.strip() if payload.anchor_text else None,
    )
    db.add(c)
    await db.flush()

    notified_ids: set[UUID] = set()
    for uid in payload.mentions:
        if uid == ctx.user_id or uid in notified_ids:
            continue
        notified_ids.add(uid)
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

    if payload.parent_comment_id:
        parent = await db.get(ContractComment, payload.parent_comment_id)
        if (
            parent
            and parent.organization_id == ctx.organization_id
            and parent.author_user_id
            and parent.author_user_id != ctx.user_id
            and parent.author_user_id not in notified_ids
        ):
            notified_ids.add(parent.author_user_id)
            await notify_user(
                db,
                organization_id=ctx.organization_id,
                recipient_user_id=parent.author_user_id,
                event_type="comment_reply",
                title=f"Reply on {contract.contract_number}",
                body=f"{ctx.user.full_name}: {payload.body[:140]}",
                entity_type="contract",
                entity_id=contract.id,
                action_url=f"/contracts/{contract.id}",
            )

    # Also notify contract owner and assigned reviewers/approvers (in-app bell)
    from app.modules.workflows.models import ApprovalDecision, ApprovalRequest

    participant_ids: set[UUID] = set()
    if contract.owner_user_id:
        participant_ids.add(contract.owner_user_id)
    assigned_rows = (
        (
            await db.execute(
                select(ApprovalDecision.approver_user_id)
                .join(ApprovalRequest, ApprovalRequest.id == ApprovalDecision.approval_request_id)
                .where(
                    ApprovalRequest.organization_id == ctx.organization_id,
                    ApprovalRequest.contract_id == contract.id,
                )
            )
        )
        .scalars()
        .all()
    )
    participant_ids.update(uid for uid in assigned_rows if uid)

    for pid in participant_ids:
        if pid == ctx.user_id or pid in notified_ids:
            continue
        notified_ids.add(pid)
        await notify_user(
            db,
            organization_id=ctx.organization_id,
            recipient_user_id=pid,
            event_type="discussion_message",
            title=f"New message on {contract.contract_number}",
            body=f"{ctx.user.full_name}: {payload.body[:140]}",
            entity_type="contract",
            entity_id=contract.id,
            action_url=f"/contracts/{contract.id}",
        )

    await db.commit()
    return {
        "id": str(c.id),
        "visibility": c.visibility,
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
    await _ensure_contract_access(db, ctx, contract_id)
    c = (
        await db.execute(
            select(ContractComment).where(
                ContractComment.id == comment_id,
                ContractComment.contract_id == contract_id,
                ContractComment.organization_id == ctx.organization_id,
                ContractComment.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if not c:
        raise NotFoundError("Comment not found.")
    if c.author_user_id != ctx.user_id and not ctx.is_owner:
        raise AuthorizationError("Only the author or admin can edit this message.")
    c.body = payload.body.strip()
    c.edited_at = datetime.now(UTC)
    await db.commit()
    return {"id": str(c.id), "body": c.body, "status": c.status}


@router.post("/contracts/{contract_id}/comments/{comment_id}/react")
async def react_contract_comment(
    contract_id: UUID,
    comment_id: UUID,
    payload: ContractCommentReact,
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    await _ensure_contract_access(db, ctx, contract_id)
    c = (
        await db.execute(
            select(ContractComment).where(
                ContractComment.id == comment_id,
                ContractComment.contract_id == contract_id,
                ContractComment.organization_id == ctx.organization_id,
                ContractComment.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if not c:
        raise NotFoundError("Comment not found.")
    reactions = dict(c.reactions or {})
    uid_str = str(ctx.user_id)
    users = list(reactions.get(payload.emoji) or [])
    if uid_str in users:
        users.remove(uid_str)
    else:
        users.append(uid_str)
    if users:
        reactions[payload.emoji] = users
    else:
        reactions.pop(payload.emoji, None)
    c.reactions = reactions
    await db.commit()
    return {"id": str(c.id), "reactions": c.reactions}


@router.delete("/contracts/{contract_id}/comments/{comment_id}", status_code=204)
async def delete_contract_comment(
    contract_id: UUID,
    comment_id: UUID,
    ctx: TenantContext = Depends(require_permission("collaboration:comment:write")),
    db: AsyncSession = Depends(get_db),
) -> None:
    await _ensure_contract_access(db, ctx, contract_id)
    c = (
        await db.execute(
            select(ContractComment).where(
                ContractComment.id == comment_id,
                ContractComment.contract_id == contract_id,
                ContractComment.organization_id == ctx.organization_id,
                ContractComment.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if not c:
        raise NotFoundError("Comment not found.")
    if c.author_user_id != ctx.user_id and not ctx.is_owner:
        raise AuthorizationError("Only the author or admin can delete this message.")
    c.deleted_at = datetime.now(UTC)
    await db.commit()


@router.post("/contracts/{contract_id}/comments/{comment_id}/resolve")
async def resolve_contract_comment(
    contract_id: UUID,
    comment_id: UUID,
    ctx: TenantContext = Depends(require_permission("collaboration:comment:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    await _ensure_contract_access(db, ctx, contract_id)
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


@router.post("/contracts/{contract_id}/comments/{comment_id}/reopen")
async def reopen_contract_comment(
    contract_id: UUID,
    comment_id: UUID,
    ctx: TenantContext = Depends(require_permission("collaboration:comment:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    await _ensure_contract_access(db, ctx, contract_id)
    c = (
        await db.execute(
            select(ContractComment).where(
                ContractComment.id == comment_id,
                ContractComment.contract_id == contract_id,
                ContractComment.organization_id == ctx.organization_id,
                ContractComment.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if not c:
        raise NotFoundError("Comment not found.")
    c.status = "open"
    await db.commit()
    return {"id": str(c.id), "status": c.status}


@router.post("/contracts/{contract_id}/comments/{comment_id}/pin")
async def toggle_pin_contract_comment(
    contract_id: UUID,
    comment_id: UUID,
    ctx: TenantContext = Depends(require_permission("collaboration:comment:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    await _ensure_contract_access(db, ctx, contract_id)
    c = (
        await db.execute(
            select(ContractComment).where(
                ContractComment.id == comment_id,
                ContractComment.contract_id == contract_id,
                ContractComment.organization_id == ctx.organization_id,
                ContractComment.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if not c:
        raise NotFoundError("Comment not found.")
    if c.pinned_at:
        c.pinned_at = None
        c.pinned_by_user_id = None
    else:
        c.pinned_at = datetime.now(UTC)
        c.pinned_by_user_id = ctx.user_id
    await db.commit()
    return {
        "id": str(c.id),
        "pinned_at": c.pinned_at.isoformat() if c.pinned_at else None,
        "pinned_by_user_id": str(c.pinned_by_user_id) if c.pinned_by_user_id else None,
    }


@router.post("/contracts/{contract_id}/comments/mark-read")
async def mark_contract_comments_read(
    contract_id: UUID,
    payload: ContractCommentsMarkRead,
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    from app.modules.contracts.service import _get_assigned_contract_ids, _is_drafter_user

    contract = await _ensure_contract(db, ctx, contract_id)
    if not await _is_drafter_user(db, ctx):
        assigned = await _get_assigned_contract_ids(db, ctx)
        if contract.id not in assigned:
            raise AuthorizationError("You do not have access to this contract's discussions.")

    stmt = select(ContractComment).where(
        ContractComment.organization_id == ctx.organization_id,
        ContractComment.contract_id == contract_id,
        ContractComment.deleted_at.is_(None),
    )
    if payload.visibility:
        stmt = stmt.where(ContractComment.visibility == payload.visibility)
    if payload.comment_ids:
        stmt = stmt.where(ContractComment.id.in_(payload.comment_ids))

    rows = (await db.execute(stmt)).scalars().all()
    uid_str = str(ctx.user_id)
    now_iso = datetime.now(UTC).isoformat()
    updated = 0
    for c in rows:
        rb = dict(c.read_by or {})
        if uid_str not in rb:
            rb[uid_str] = now_iso
            c.read_by = rb
            updated += 1
    if updated:
        await db.commit()
    return {"marked_count": updated}


@router.get("/contracts/{contract_id}/notes")
async def list_contract_notes(
    contract_id: UUID,
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    await _ensure_contract_access(db, ctx, contract_id)
    rows = (
        await db.execute(
            select(ContractNote)
            .where(
                ContractNote.organization_id == ctx.organization_id,
                ContractNote.contract_id == contract_id,
                ContractNote.author_user_id == ctx.user_id,
            )
            .order_by(ContractNote.updated_at.desc())
        )
    ).scalars().all()
    return [
        {
            "id": str(n.id),
            "title": n.title,
            "body": n.body,
            "created_at": n.created_at.isoformat(),
            "updated_at": n.updated_at.isoformat(),
        }
        for n in rows
    ]


@router.post("/contracts/{contract_id}/notes", status_code=status.HTTP_201_CREATED)
async def create_contract_note(
    contract_id: UUID,
    payload: ContractNoteCreate,
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    await _ensure_contract_access(db, ctx, contract_id)
    note = ContractNote(
        organization_id=ctx.organization_id,
        contract_id=contract_id,
        author_user_id=ctx.user_id,
        title=payload.title.strip() if payload.title and payload.title.strip() else None,
        body=payload.body.strip(),
    )
    db.add(note)
    await db.commit()
    await db.refresh(note)
    return {
        "id": str(note.id),
        "title": note.title,
        "body": note.body,
        "created_at": note.created_at.isoformat(),
        "updated_at": note.updated_at.isoformat(),
    }


@router.patch("/contracts/{contract_id}/notes/{note_id}")
async def update_contract_note(
    contract_id: UUID,
    note_id: UUID,
    payload: ContractNoteUpdate,
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    await _ensure_contract_access(db, ctx, contract_id)
    note = (
        await db.execute(
            select(ContractNote).where(
                ContractNote.id == note_id,
                ContractNote.contract_id == contract_id,
                ContractNote.organization_id == ctx.organization_id,
                ContractNote.author_user_id == ctx.user_id,
            )
        )
    ).scalar_one_or_none()
    if not note:
        raise NotFoundError("Note not found.")
    if payload.title is not None:
        note.title = payload.title.strip() if payload.title.strip() else None
    if payload.body is not None:
        note.body = payload.body.strip()
    note.updated_at = datetime.now(UTC)
    await db.commit()
    return {
        "id": str(note.id),
        "title": note.title,
        "body": note.body,
        "created_at": note.created_at.isoformat(),
        "updated_at": note.updated_at.isoformat(),
    }


@router.delete("/contracts/{contract_id}/notes/{note_id}", status_code=204)
async def delete_contract_note(
    contract_id: UUID,
    note_id: UUID,
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> None:
    await _ensure_contract_access(db, ctx, contract_id)
    note = (
        await db.execute(
            select(ContractNote).where(
                ContractNote.id == note_id,
                ContractNote.contract_id == contract_id,
                ContractNote.organization_id == ctx.organization_id,
                ContractNote.author_user_id == ctx.user_id,
            )
        )
    ).scalar_one_or_none()
    if not note:
        raise NotFoundError("Note not found.")
    await db.delete(note)
    await db.commit()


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
            f"<p>Hello {link.recipient_name},</p><p><a href='{review_url}'>Review Contract</a></p>"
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
                    ContractComment.visibility == "external",
                    ContractComment.is_internal.is_(False),
                    ContractComment.deleted_at.is_(None),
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
        visibility="external",
    )
    db.add(c)
    await db.commit()
    return {"id": str(c.id), "body": c.body, "created_at": c.created_at.isoformat()}
