from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.deps import AuthContext, TenantContext, get_current_auth
from app.core.exceptions import AppError, NotFoundError
from app.core.security import generate_random_token, hash_password, sha256_hex
from app.modules.audit.service import record_audit_log
from app.modules.auth.models import PasswordResetToken, User
from app.modules.auth.schemas import WorkspaceSummary
from app.modules.notifications.email import enqueue_and_send_email
from app.modules.notifications.templates import render_email_html
from app.modules.organizations import service as org_service
from app.modules.organizations.models import OrganizationMembership
from app.modules.organizations.schemas import (
    DepartmentCreateRequest,
    DepartmentItem,
    DepartmentUpdateRequest,
    InvitationAcceptRequest,
    InvitationCreateRequest,
    InvitationItem,
    MemberItem,
    MemberUpdateRequest,
    OrganizationCreateRequest,
    OrganizationDetail,
    OrganizationUpdateRequest,
)
from app.modules.rbac.deps import require_permission

router = APIRouter(tags=["Organizations & Workspaces"])


@router.post("/organizations", response_model=WorkspaceSummary, status_code=status.HTTP_201_CREATED)
async def create_organization(
    payload: OrganizationCreateRequest,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> WorkspaceSummary:
    return await org_service.create_organization(db, auth=auth, payload=payload)


@router.get("/organizations/current", response_model=OrganizationDetail)
async def get_current_organization(
    ctx: TenantContext = Depends(require_permission("organizations:workspace:read")),
) -> OrganizationDetail:
    return org_service._org_detail(ctx.organization)


@router.patch("/organizations/current", response_model=OrganizationDetail)
async def patch_current_organization(
    payload: OrganizationUpdateRequest,
    ctx: TenantContext = Depends(require_permission("organizations:workspace:update")),
    db: AsyncSession = Depends(get_db),
) -> OrganizationDetail:
    return await org_service.update_current_organization(db, ctx=ctx, payload=payload)


@router.get("/organizations/current/departments", response_model=list[DepartmentItem])
async def list_departments(
    ctx: TenantContext = Depends(require_permission("organizations:workspace:read")),
    db: AsyncSession = Depends(get_db),
) -> list[DepartmentItem]:
    return await org_service.list_departments(db, ctx=ctx)


@router.post(
    "/organizations/current/departments",
    response_model=DepartmentItem,
    status_code=status.HTTP_201_CREATED,
)
async def create_department(
    payload: DepartmentCreateRequest,
    ctx: TenantContext = Depends(require_permission("organizations:department:manage")),
    db: AsyncSession = Depends(get_db),
) -> DepartmentItem:
    return await org_service.create_department(db, ctx=ctx, payload=payload)


@router.patch("/organizations/current/departments/{dept_id}", response_model=DepartmentItem)
async def update_department(
    dept_id: UUID,
    payload: DepartmentUpdateRequest,
    ctx: TenantContext = Depends(require_permission("organizations:department:manage")),
    db: AsyncSession = Depends(get_db),
) -> DepartmentItem:
    return await org_service.update_department(db, ctx=ctx, dept_id=dept_id, payload=payload)


@router.delete(
    "/organizations/current/departments/{dept_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_department(
    dept_id: UUID,
    ctx: TenantContext = Depends(require_permission("organizations:department:manage")),
    db: AsyncSession = Depends(get_db),
) -> None:
    await org_service.delete_department(db, ctx=ctx, dept_id=dept_id)


@router.get("/organizations/current/members", response_model=list[MemberItem])
async def list_members(
    ctx: TenantContext = Depends(require_permission("organizations:member:read")),
    db: AsyncSession = Depends(get_db),
) -> list[MemberItem]:
    return await org_service.list_members(db, ctx=ctx)


@router.patch("/organizations/current/members/{membership_id}", response_model=MemberItem)
async def update_member(
    membership_id: UUID,
    payload: MemberUpdateRequest,
    ctx: TenantContext = Depends(require_permission("organizations:member:manage")),
    db: AsyncSession = Depends(get_db),
) -> MemberItem:
    return await org_service.update_member(
        db, ctx=ctx, membership_id=membership_id, payload=payload
    )


@router.delete(
    "/organizations/current/members/{membership_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_member(
    membership_id: UUID,
    ctx: TenantContext = Depends(require_permission("organizations:member:manage")),
    db: AsyncSession = Depends(get_db),
) -> None:
    await org_service.remove_member(db, ctx=ctx, membership_id=membership_id)


class AdminCreateMemberRequest(BaseModel):
    full_name: str = Field(min_length=1, max_length=160)
    email: str = Field(min_length=3, max_length=255)
    job_title: str | None = Field(default=None, max_length=120)
    role_id: UUID | None = None
    password: str | None = Field(default=None, min_length=8, max_length=128)
    send_welcome_email: bool = True


@router.post(
    "/organizations/current/members/create",
    status_code=status.HTTP_201_CREATED,
)
async def admin_create_member(
    payload: AdminCreateMemberRequest,
    ctx: TenantContext = Depends(require_permission("organizations:member:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Directly create an organization user, assign role/designation, and send Welcome email."""
    from app.modules.rbac.models import Role, UserRoleAssignment

    normalized_email = payload.email.strip().lower()
    if "@" not in normalized_email:
        raise AppError("Enter a valid email address.", code="INVALID_EMAIL", status_code=422)

    existing_user = (
        await db.execute(select(User).where(User.email == normalized_email))
    ).scalar_one_or_none()

    created_new_user = False
    password_link_url: str | None = None
    now = datetime.now(UTC)

    if existing_user:
        user = existing_user
        if user.email_verified_at is None:
            user.email_verified_at = now
    else:
        raw_pw = payload.password or generate_random_token(24)
        user = User(
            email=normalized_email,
            full_name=payload.full_name.strip(),
            password_hash=hash_password(raw_pw),
            email_verified_at=now,
            is_active=True,
        )
        db.add(user)
        await db.flush()
        created_new_user = True

    existing_mem = (
        await db.execute(
            select(OrganizationMembership).where(
                OrganizationMembership.organization_id == ctx.organization_id,
                OrganizationMembership.user_id == user.id,
            )
        )
    ).scalar_one_or_none()

    if existing_mem:
        existing_mem.status = "active"
        if payload.job_title is not None:
            existing_mem.job_title = payload.job_title.strip() or None
        membership = existing_mem
    else:
        membership = OrganizationMembership(
            organization_id=ctx.organization_id,
            user_id=user.id,
            status="active",
            is_owner=False,
            job_title=(payload.job_title or "").strip() or None,
        )
        db.add(membership)
        await db.flush()

    assigned_role_name: str | None = None
    if payload.role_id:
        role = await db.get(Role, payload.role_id)
        if not role or role.organization_id != ctx.organization_id:
            raise AppError("Selected role not found.", code="ROLE_NOT_FOUND", status_code=404)
        assigned_role_name = role.name
        has_assign = (
            await db.execute(
                select(UserRoleAssignment.id).where(
                    UserRoleAssignment.organization_id == ctx.organization_id,
                    UserRoleAssignment.membership_id == membership.id,
                    UserRoleAssignment.role_id == role.id,
                )
            )
        ).scalar_one_or_none()
        if not has_assign:
            db.add(
                UserRoleAssignment(
                    organization_id=ctx.organization_id,
                    membership_id=membership.id,
                    role_id=role.id,
                    assigned_by_user_id=ctx.user_id,
                )
            )

    if payload.send_welcome_email:
        if created_new_user and not payload.password:
            reset_tok = generate_random_token(32)
            db.add(
                PasswordResetToken(
                    user_id=user.id,
                    email=user.email,
                    token_hash=sha256_hex(reset_tok),
                    expires_at=now + timedelta(hours=24),
                )
            )
            await db.flush()
            password_link_url = f"{settings.frontend_url}/reset-password?token={reset_tok}"
            cta_label = "Set Password & Sign In"
            cta_url = password_link_url
            note = "This setup link expires in 24 hours. Use Forgot Password anytime after."
        else:
            cta_label = "Open Clausen"
            cta_url = f"{settings.frontend_url}/login"
            note = (
                "Optional two-factor authentication (2FA) can be enabled "
                "anytime in Profile & Settings."
            )

        details = [
            ("Workspace", ctx.organization.name),
            ("Email", user.email),
        ]
        if assigned_role_name:
            details.append(("Role", assigned_role_name))
        if membership.job_title:
            details.append(("Designation", membership.job_title))

        await enqueue_and_send_email(
            db,
            recipient_email=user.email,
            subject=f"Welcome to {ctx.organization.name} on Clausen",
            template_key="welcome_admin_created",
            html_body=render_email_html(
                title=f"Welcome to {ctx.organization.name}",
                badge_label="Account Created",
                badge_tone="success",
                greeting=f"Hi {user.full_name},",
                intro=(
                    f"{ctx.user.full_name} added you to {ctx.organization.name} on Clausen. "
                    "Click below to access your workspace."
                ),
                details=details,
                cta_label=cta_label,
                cta_url=cta_url,
                note=note,
            ),
            text_body=(
                f"Welcome to {ctx.organization.name} on Clausen, {user.full_name}!\n\n"
                f"{cta_label}: {cta_url}\n"
            ),
            organization_id=ctx.organization_id,
            aggregate_type="organization_membership",
            aggregate_id=membership.id,
        )

    await record_audit_log(
        db,
        action="organization.member.created",
        resource_type="organization_membership",
        resource_id=membership.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        after_state={
            "email": user.email,
            "full_name": user.full_name,
            "role": assigned_role_name,
            "job_title": membership.job_title,
            "welcome_email_sent": payload.send_welcome_email,
        },
    )
    await db.commit()
    return {
        "membership_id": str(membership.id),
        "user_id": str(user.id),
        "email": user.email,
        "full_name": user.full_name,
        "job_title": membership.job_title,
        "role_name": assigned_role_name,
        "welcome_email_sent": payload.send_welcome_email,
        "password_setup_link_sent": bool(password_link_url),
    }


@router.post("/organizations/current/members/{membership_id}/send-welcome")
async def resend_member_welcome_email(
    membership_id: UUID,
    ctx: TenantContext = Depends(require_permission("organizations:member:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Trigger/resend a branded HTML Welcome email for an existing workspace member."""
    mem = (
        await db.execute(
            select(OrganizationMembership).where(
                OrganizationMembership.id == membership_id,
                OrganizationMembership.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not mem:
        raise NotFoundError("Member not found.")
    user = await db.get(User, mem.user_id)
    if not user:
        raise NotFoundError("User account not found.")

    login_url = f"{settings.frontend_url}/login"
    await enqueue_and_send_email(
        db,
        recipient_email=user.email,
        subject=f"Welcome to {ctx.organization.name} on Clausen",
        template_key="welcome_manual",
        html_body=render_email_html(
            title=f"Welcome to {ctx.organization.name}",
            badge_label="Workspace Access",
            badge_tone="info",
            greeting=f"Hi {user.full_name},",
            intro=(
                f"Your {ctx.organization.name} workspace on Clausen is ready. "
                "Sign in anytime to view your assigned contracts, reviews, and approvals."
            ),
            details=[
                ("Workspace", ctx.organization.name),
                ("Email", user.email),
                *([("Designation", mem.job_title)] if mem.job_title else []),
            ],
            cta_label="Open Clausen",
            cta_url=login_url,
            note=(
                "Forgot your password? Use the Forgot Password link on the sign-in page. "
                "You can also enable optional 2FA under Profile & Settings."
            ),
        ),
        text_body=(
            f"Welcome to {ctx.organization.name} on Clausen, {user.full_name}!\n\n"
            f"Sign in at: {login_url}\n"
        ),
        organization_id=ctx.organization_id,
        aggregate_type="organization_membership",
        aggregate_id=mem.id,
    )
    await record_audit_log(
        db,
        action="organization.member.welcome_sent",
        resource_type="organization_membership",
        resource_id=mem.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        after_state={"email": user.email},
    )
    await db.commit()
    return {"sent": True, "email": user.email}


@router.get("/organizations/current/invitations", response_model=list[InvitationItem])
async def list_invitations(
    ctx: TenantContext = Depends(require_permission("organizations:member:manage")),
    db: AsyncSession = Depends(get_db),
) -> list[InvitationItem]:
    return await org_service.list_invitations(db, ctx=ctx)


@router.post(
    "/organizations/current/invitations",
    response_model=InvitationItem,
    status_code=status.HTTP_201_CREATED,
)
async def create_invitation(
    payload: InvitationCreateRequest,
    ctx: TenantContext = Depends(require_permission("organizations:member:manage")),
    db: AsyncSession = Depends(get_db),
) -> InvitationItem:
    return await org_service.create_invitation(db, ctx=ctx, payload=payload)


@router.post(
    "/organizations/current/invitations/{invitation_id}/revoke",
    response_model=InvitationItem,
)
async def revoke_invitation(
    invitation_id: UUID,
    ctx: TenantContext = Depends(require_permission("organizations:member:manage")),
    db: AsyncSession = Depends(get_db),
) -> InvitationItem:
    return await org_service.revoke_invitation(db, ctx=ctx, invitation_id=invitation_id)


@router.post("/invitations/accept", response_model=WorkspaceSummary)
async def accept_invitation(
    payload: InvitationAcceptRequest,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> WorkspaceSummary:
    return await org_service.accept_invitation(db, auth=auth, token=payload.token)
