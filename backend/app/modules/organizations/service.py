from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.deps import AuthContext, TenantContext
from app.core.exceptions import AppError, AuthorizationError, ConflictError, NotFoundError
from app.core.security import generate_random_token, sha256_hex
from app.modules.audit.service import record_audit_log
from app.modules.auth.models import User
from app.modules.auth.schemas import WorkspaceSummary
from app.modules.auth.service import create_unique_org_slug
from app.modules.notifications.email import enqueue_and_send_email
from app.modules.organizations.models import (
    Department,
    DepartmentMembership,
    Organization,
    OrganizationInvitation,
    OrganizationMembership,
)
from app.modules.organizations.schemas import (
    DepartmentCreateRequest,
    DepartmentItem,
    DepartmentUpdateRequest,
    InvitationCreateRequest,
    InvitationItem,
    MemberItem,
    MemberUpdateRequest,
    OrganizationCreateRequest,
    OrganizationDetail,
    OrganizationUpdateRequest,
)


def _org_detail(org: Organization) -> OrganizationDetail:
    return OrganizationDetail(
        id=org.id,
        name=org.name,
        slug=org.slug,
        legal_name=org.legal_name,
        industry=org.industry,
        country_code=org.country_code,
        default_currency=org.default_currency,
        timezone=org.timezone,
        contract_number_prefix=org.contract_number_prefix,
        contract_number_seq=org.contract_number_seq,
        storage_quota_bytes=org.storage_quota_bytes,
        storage_used_bytes=org.storage_used_bytes,
        settings=org.settings or {},
        status=org.status,
        created_at=org.created_at,
    )


async def create_organization(
    db: AsyncSession,
    *,
    auth: AuthContext,
    payload: OrganizationCreateRequest,
) -> WorkspaceSummary:
    """Create a new tenant organization with the current user as owner."""
    slug = await create_unique_org_slug(db, payload.name)
    org = Organization(
        name=payload.name.strip(),
        slug=slug,
        legal_name=payload.legal_name,
        industry=payload.industry,
        country_code=payload.country_code.upper() if payload.country_code else None,
        default_currency=payload.default_currency.upper(),
        timezone=payload.timezone,
        contract_number_prefix=payload.contract_number_prefix.upper(),
    )
    db.add(org)
    await db.flush()

    membership = OrganizationMembership(
        organization_id=org.id,
        user_id=auth.user.id,
        status="active",
        is_owner=True,
        job_title="Owner",
    )
    db.add(membership)
    await db.flush()

    try:
        from app.modules.rbac.service import seed_organization_roles

        await seed_organization_roles(db, organization_id=org.id, owner_membership=membership)
    except ImportError:
        pass
    try:
        from app.modules.contracts.service import seed_contract_defaults

        await seed_contract_defaults(db, organization_id=org.id)
    except ImportError:
        pass

    await record_audit_log(
        db,
        action="organization.created",
        resource_type="organization",
        resource_id=org.id,
        organization_id=org.id,
        actor_user_id=auth.user.id,
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
        request_id=auth.request_id,
        after_state={"name": org.name, "slug": org.slug},
    )
    await db.commit()

    return WorkspaceSummary(
        id=org.id,
        name=org.name,
        slug=org.slug,
        is_owner=True,
        membership_id=membership.id,
        status=org.status,
    )


async def update_current_organization(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    payload: OrganizationUpdateRequest,
) -> OrganizationDetail:
    """Update active workspace profile and settings."""
    org = ctx.organization
    before = {"name": org.name, "default_currency": org.default_currency}

    if payload.name is not None:
        org.name = payload.name.strip()
    if payload.legal_name is not None:
        org.legal_name = payload.legal_name
    if payload.industry is not None:
        org.industry = payload.industry
    if payload.country_code is not None:
        org.country_code = payload.country_code.upper()
    if payload.default_currency is not None:
        org.default_currency = payload.default_currency.upper()
    if payload.timezone is not None:
        org.timezone = payload.timezone
    if payload.contract_number_prefix is not None:
        org.contract_number_prefix = payload.contract_number_prefix.upper()
    if payload.settings is not None:
        org.settings = {**(org.settings or {}), **payload.settings}

    await record_audit_log(
        db,
        action="organization.updated",
        resource_type="organization",
        resource_id=org.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        ip_address=ctx.ip_address,
        user_agent=ctx.user_agent,
        request_id=ctx.request_id,
        before_state=before,
        after_state={"name": org.name, "default_currency": org.default_currency},
    )
    await db.commit()
    await db.refresh(org)
    return _org_detail(org)


async def list_departments(db: AsyncSession, *, ctx: TenantContext) -> list[DepartmentItem]:
    rows = (
        (
            await db.execute(
                select(Department)
                .where(Department.organization_id == ctx.organization_id)
                .order_by(Department.name.asc())
            )
        )
        .scalars()
        .all()
    )
    return [
        DepartmentItem(
            id=d.id,
            organization_id=d.organization_id,
            parent_department_id=d.parent_department_id,
            name=d.name,
            code=d.code,
            head_user_id=d.head_user_id,
            created_at=d.created_at,
        )
        for d in rows
    ]


async def create_department(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    payload: DepartmentCreateRequest,
) -> DepartmentItem:
    existing = (
        await db.execute(
            select(Department.id).where(
                Department.organization_id == ctx.organization_id,
                func.lower(Department.name) == payload.name.strip().lower(),
            )
        )
    ).scalar_one_or_none()
    if existing:
        raise ConflictError("Department with this name already exists.")

    if payload.parent_department_id:
        parent = await db.get(Department, payload.parent_department_id)
        if not parent or parent.organization_id != ctx.organization_id:
            raise NotFoundError("Parent department not found.")

    dept = Department(
        organization_id=ctx.organization_id,
        parent_department_id=payload.parent_department_id,
        name=payload.name.strip(),
        code=payload.code,
        head_user_id=payload.head_user_id,
    )
    db.add(dept)
    await db.flush()

    await record_audit_log(
        db,
        action="department.created",
        resource_type="department",
        resource_id=dept.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        ip_address=ctx.ip_address,
        user_agent=ctx.user_agent,
        request_id=ctx.request_id,
        after_state={"name": dept.name},
    )
    await db.commit()
    return DepartmentItem(
        id=dept.id,
        organization_id=dept.organization_id,
        parent_department_id=dept.parent_department_id,
        name=dept.name,
        code=dept.code,
        head_user_id=dept.head_user_id,
        created_at=dept.created_at,
    )


async def update_department(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    dept_id: UUID,
    payload: DepartmentUpdateRequest,
) -> DepartmentItem:
    dept = (
        await db.execute(
            select(Department).where(
                Department.id == dept_id,
                Department.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not dept:
        raise NotFoundError("Department not found.")

    if payload.name is not None:
        dept.name = payload.name.strip()
    if payload.code is not None:
        dept.code = payload.code
    if payload.parent_department_id is not None:
        if payload.parent_department_id == dept.id:
            raise AppError("Department cannot be its own parent.")
        parent = (
            await db.execute(
                select(Department).where(
                    Department.id == payload.parent_department_id,
                    Department.organization_id == ctx.organization_id,
                )
            )
        ).scalar_one_or_none()
        if not parent:
            raise NotFoundError("Parent department not found.")
        dept.parent_department_id = parent.id
    if payload.head_user_id is not None:
        dept.head_user_id = payload.head_user_id

    await db.commit()
    await db.refresh(dept)
    return DepartmentItem(
        id=dept.id,
        organization_id=dept.organization_id,
        parent_department_id=dept.parent_department_id,
        name=dept.name,
        code=dept.code,
        head_user_id=dept.head_user_id,
        created_at=dept.created_at,
    )


async def delete_department(db: AsyncSession, *, ctx: TenantContext, dept_id: UUID) -> None:
    dept = (
        await db.execute(
            select(Department).where(
                Department.id == dept_id,
                Department.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not dept:
        raise NotFoundError("Department not found.")
    await db.delete(dept)
    await db.commit()


async def list_members(db: AsyncSession, *, ctx: TenantContext) -> list[MemberItem]:
    rows = (
        await db.execute(
            select(OrganizationMembership, User)
            .join(User, User.id == OrganizationMembership.user_id)
            .where(OrganizationMembership.organization_id == ctx.organization_id)
            .order_by(OrganizationMembership.joined_at.asc())
        )
    ).all()

    dept_rows = (
        (
            await db.execute(
                select(DepartmentMembership).where(
                    DepartmentMembership.organization_id == ctx.organization_id
                )
            )
        )
        .scalars()
        .all()
    )
    depts_by_member: dict[UUID, list[UUID]] = {}
    for dm in dept_rows:
        depts_by_member.setdefault(dm.membership_id, []).append(dm.department_id)

    # Fetch roles & permissions for each member in this workspace
    from app.modules.rbac.models import Permission, Role, RolePermission, UserRoleAssignment

    role_rows = (
        await db.execute(
            select(UserRoleAssignment.membership_id, Role.id, Role.name, Role.slug)
            .join(Role, Role.id == UserRoleAssignment.role_id)
            .where(UserRoleAssignment.organization_id == ctx.organization_id)
            .order_by(Role.name.asc())
        )
    ).all()
    roles_by_member: dict[UUID, list[str]] = {}
    slugs_by_member: dict[UUID, list[str]] = {}
    role_ids_by_member: dict[UUID, set[UUID]] = {}
    for mem_id, r_id, r_name, r_slug in role_rows:
        roles_by_member.setdefault(mem_id, []).append(r_name)
        slugs_by_member.setdefault(mem_id, []).append(r_slug)
        role_ids_by_member.setdefault(mem_id, set()).add(r_id)

    rp_rows = (
        await db.execute(
            select(RolePermission.role_id, Permission.code)
            .join(Permission, Permission.id == RolePermission.permission_id)
            .join(Role, Role.id == RolePermission.role_id)
            .where(Role.organization_id == ctx.organization_id)
        )
    ).all()
    perms_by_role: dict[UUID, set[str]] = {}
    for r_id, p_code in rp_rows:
        perms_by_role.setdefault(r_id, set()).add(p_code)

    def _derive_user_type(is_owner: bool, slugs: list[str], job_title: str | None) -> str:
        if is_owner or "owner" in slugs:
            return "Admin / Owner"
        if "contract_manager" in slugs or "legal_admin" in slugs:
            return "Drafter"
        if "legal_reviewer" in slugs:
            return "Reviewer"
        if "executive" in slugs:
            return "Approver"
        if "viewer" in slugs:
            return (
                "Authorized Signatory"
                if "sign" in (job_title or "").lower()
                else "Viewer"
            )
        return "Team Member"

    items: list[MemberItem] = []
    for mem, user in rows:
        slugs = slugs_by_member.get(mem.id, [])
        if mem.is_owner:
            member_perms = ["* (All permissions)"]
        else:
            pset: set[str] = set()
            for rid in role_ids_by_member.get(mem.id, set()):
                pset.update(perms_by_role.get(rid, set()))
            member_perms = sorted(pset)
        items.append(
            MemberItem(
                id=mem.id,
                user_id=user.id,
                email=user.email,
                full_name=user.full_name,
                status=mem.status,
                is_owner=mem.is_owner,
                job_title=mem.job_title,
                user_type=_derive_user_type(mem.is_owner, slugs, mem.job_title),
                roles=roles_by_member.get(mem.id, []),
                role_slugs=slugs,
                permissions=member_perms,
                email_verified=user.email_verified_at is not None,
                mfa_enabled=bool(user.mfa_enabled),
                last_login_at=user.last_login_at,
                department_ids=depts_by_member.get(mem.id, []),
                joined_at=mem.joined_at,
            )
        )
    return items


async def update_member(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    membership_id: UUID,
    payload: MemberUpdateRequest,
) -> MemberItem:
    row = (
        await db.execute(
            select(OrganizationMembership, User)
            .join(User, User.id == OrganizationMembership.user_id)
            .where(
                OrganizationMembership.id == membership_id,
                OrganizationMembership.organization_id == ctx.organization_id,
            )
        )
    ).first()
    if not row:
        raise NotFoundError("Organization member not found.")
    mem, user = row

    if payload.status is not None:
        if mem.is_owner and payload.status != "active":
            raise AppError("Organization owner cannot be suspended or removed.")
        mem.status = payload.status
    if payload.job_title is not None:
        mem.job_title = payload.job_title

    if payload.role_id is not None:
        from app.modules.rbac.models import Role, UserRoleAssignment

        if mem.is_owner:
            raise AppError(
                "The organization owner's role cannot be changed.",
                code="OWNER_ROLE_LOCKED",
                status_code=400,
            )
        new_role = await db.get(Role, payload.role_id)
        if not new_role or new_role.organization_id != ctx.organization_id:
            raise NotFoundError("Selected role was not found in this workspace.")

        await db.execute(
            delete(UserRoleAssignment).where(
                UserRoleAssignment.organization_id == ctx.organization_id,
                UserRoleAssignment.membership_id == mem.id,
            )
        )
        db.add(
            UserRoleAssignment(
                organization_id=ctx.organization_id,
                membership_id=mem.id,
                role_id=new_role.id,
                assigned_by_user_id=ctx.user_id,
            )
        )
        await record_audit_log(
            db,
            action="organization.member.role_changed",
            resource_type="organization_membership",
            resource_id=mem.id,
            organization_id=ctx.organization_id,
            actor_user_id=ctx.user_id,
            after_state={"email": user.email, "role": new_role.name, "role_slug": new_role.slug},
        )

    if payload.department_ids is not None:
        valid_depts = set(
            (
                await db.execute(
                    select(Department.id).where(
                        Department.organization_id == ctx.organization_id,
                        Department.id.in_(payload.department_ids),
                    )
                )
            )
            .scalars()
            .all()
        )
        if len(valid_depts) != len(set(payload.department_ids)):
            raise NotFoundError("One or more departments were not found in this workspace.")

        await db.execute(
            delete(DepartmentMembership).where(
                DepartmentMembership.organization_id == ctx.organization_id,
                DepartmentMembership.membership_id == mem.id,
            )
        )
        for dept_id in valid_depts:
            db.add(
                DepartmentMembership(
                    organization_id=ctx.organization_id,
                    department_id=dept_id,
                    membership_id=mem.id,
                )
            )

    await db.commit()
    dept_ids = list(
        (
            await db.execute(
                select(DepartmentMembership.department_id).where(
                    DepartmentMembership.organization_id == ctx.organization_id,
                    DepartmentMembership.membership_id == mem.id,
                )
            )
        )
        .scalars()
        .all()
    )
    return MemberItem(
        id=mem.id,
        user_id=user.id,
        email=user.email,
        full_name=user.full_name,
        status=mem.status,
        is_owner=mem.is_owner,
        job_title=mem.job_title,
        department_ids=dept_ids,
        joined_at=mem.joined_at,
    )


async def remove_member(db: AsyncSession, *, ctx: TenantContext, membership_id: UUID) -> None:
    mem = (
        await db.execute(
            select(OrganizationMembership).where(
                OrganizationMembership.id == membership_id,
                OrganizationMembership.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not mem:
        raise NotFoundError("Organization member not found.")
    if mem.is_owner:
        raise AppError("Organization owner cannot be removed.")
    await db.delete(mem)
    await db.commit()


def _invitation_item(inv: OrganizationInvitation) -> InvitationItem:
    return InvitationItem(
        id=inv.id,
        organization_id=inv.organization_id,
        email=inv.email,
        role_ids=[UUID(str(r)) for r in (inv.role_ids or [])],
        department_ids=[UUID(str(d)) for d in (inv.department_ids or [])],
        status=inv.status,
        expires_at=inv.expires_at,
        accepted_at=inv.accepted_at,
        created_at=inv.created_at,
    )


async def list_invitations(db: AsyncSession, *, ctx: TenantContext) -> list[InvitationItem]:
    rows = (
        (
            await db.execute(
                select(OrganizationInvitation)
                .where(OrganizationInvitation.organization_id == ctx.organization_id)
                .order_by(OrganizationInvitation.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    return [_invitation_item(inv) for inv in rows]


async def create_invitation(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    payload: InvitationCreateRequest,
) -> InvitationItem:
    normalized_email = payload.email.strip().lower()

    existing_member = (
        await db.execute(
            select(OrganizationMembership.id)
            .join(User, User.id == OrganizationMembership.user_id)
            .where(
                OrganizationMembership.organization_id == ctx.organization_id,
                func.lower(User.email) == normalized_email,
                OrganizationMembership.status == "active",
            )
        )
    ).scalar_one_or_none()
    if existing_member:
        raise ConflictError("User is already an active member of this organization.")

    if payload.department_ids:
        found_depts = set(
            (
                await db.execute(
                    select(Department.id).where(
                        Department.organization_id == ctx.organization_id,
                        Department.id.in_(payload.department_ids),
                    )
                )
            )
            .scalars()
            .all()
        )
        if len(found_depts) != len(set(payload.department_ids)):
            raise NotFoundError("One or more specified departments do not exist.")

    raw_token = generate_random_token(32)
    inv = OrganizationInvitation(
        organization_id=ctx.organization_id,
        email=normalized_email,
        invited_by_user_id=ctx.user_id,
        role_ids=[str(r) for r in payload.role_ids],
        department_ids=[str(d) for d in payload.department_ids],
        token_hash=sha256_hex(raw_token),
        status="pending",
        expires_at=datetime.now(UTC) + timedelta(days=7),
    )
    db.add(inv)
    await db.flush()

    invite_url = f"{settings.frontend_url}/invitations/accept?token={raw_token}"
    from app.modules.notifications.templates import render_email_html

    await enqueue_and_send_email(
        db,
        recipient_email=normalized_email,
        subject=f"You have been invited to {ctx.organization.name} on Clausen",
        template_key="org_invitation",
        html_body=render_email_html(
            title=f"Join {ctx.organization.name}",
            badge_label="Workspace Invitation",
            badge_tone="info",
            greeting="Hello,",
            intro=(
                f"{ctx.user.full_name} invited you to collaborate in "
                f"{ctx.organization.name} on Clausen."
            ),
            details=[
                ("Workspace", ctx.organization.name),
                ("Invited By", ctx.user.full_name),
                ("Expires In", "7 days"),
            ],
            cta_label="Accept Invitation",
            cta_url=invite_url,
            note="You must verify your email address before accepting this invitation.",
        ),
        text_body=(
            f"{ctx.user.full_name} invited you to join {ctx.organization.name} "
            f"on Clausen.\n\n"
            f"Accept invitation:\n{invite_url}\n"
        ),
        organization_id=ctx.organization_id,
        aggregate_type="organization_invitation",
        aggregate_id=inv.id,
    )

    await record_audit_log(
        db,
        action="organization.invitation.created",
        resource_type="organization_invitation",
        resource_id=inv.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        ip_address=ctx.ip_address,
        user_agent=ctx.user_agent,
        request_id=ctx.request_id,
        after_state={"email": normalized_email},
    )
    await db.commit()
    return _invitation_item(inv)


async def revoke_invitation(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    invitation_id: UUID,
) -> InvitationItem:
    inv = (
        await db.execute(
            select(OrganizationInvitation).where(
                OrganizationInvitation.id == invitation_id,
                OrganizationInvitation.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not inv:
        raise NotFoundError("Invitation not found.")
    inv.status = "revoked"
    await db.commit()
    return _invitation_item(inv)


async def accept_invitation(
    db: AsyncSession,
    *,
    auth: AuthContext,
    token: str,
) -> WorkspaceSummary:
    """Accept an invitation for the currently authenticated verified user."""
    if auth.user.email_verified_at is None:
        raise AuthorizationError(
            "Verify your email address before accepting a workspace invitation.",
            code="EMAIL_NOT_VERIFIED",
        )

    token_hash = sha256_hex(token)
    now = datetime.now(UTC)

    inv = (
        await db.execute(
            select(OrganizationInvitation).where(OrganizationInvitation.token_hash == token_hash)
        )
    ).scalar_one_or_none()
    if not inv or inv.status != "pending" or inv.expires_at <= now:
        raise AppError(
            "Invitation is invalid, revoked, or expired.",
            code="INVALID_INVITATION",
            status_code=400,
        )

    if inv.email.lower() != auth.user.email.lower():
        raise AuthorizationError(
            "This invitation was issued to a different email address.",
            code="INVITATION_EMAIL_MISMATCH",
        )

    org = await db.get(Organization, inv.organization_id)
    if not org or org.status != "active":
        raise NotFoundError("Target organization is unavailable.")

    membership = (
        await db.execute(
            select(OrganizationMembership).where(
                OrganizationMembership.organization_id == org.id,
                OrganizationMembership.user_id == auth.user.id,
            )
        )
    ).scalar_one_or_none()

    if membership:
        membership.status = "active"
    else:
        membership = OrganizationMembership(
            organization_id=org.id,
            user_id=auth.user.id,
            status="active",
            is_owner=False,
        )
        db.add(membership)
        await db.flush()

    for raw_dept_id in inv.department_ids or []:
        dept_id = UUID(str(raw_dept_id))
        exists = (
            await db.execute(
                select(DepartmentMembership.id).where(
                    DepartmentMembership.organization_id == org.id,
                    DepartmentMembership.department_id == dept_id,
                    DepartmentMembership.membership_id == membership.id,
                )
            )
        ).scalar_one_or_none()
        if not exists:
            db.add(
                DepartmentMembership(
                    organization_id=org.id,
                    department_id=dept_id,
                    membership_id=membership.id,
                )
            )

    if inv.role_ids:
        try:
            from app.modules.rbac.service import assign_roles_to_membership

            await assign_roles_to_membership(
                db,
                organization_id=org.id,
                membership_id=membership.id,
                role_ids=[UUID(str(r)) for r in inv.role_ids],
                assigned_by_user_id=inv.invited_by_user_id,
            )
        except ImportError:
            pass

    inv.status = "accepted"
    inv.accepted_at = now
    from app.modules.notifications.templates import render_email_html

    dashboard_url = f"{settings.frontend_url}/dashboard"
    await enqueue_and_send_email(
        db,
        recipient_email=auth.user.email,
        subject=f"Welcome to {org.name} on Clausen",
        template_key="welcome_org_member",
        html_body=render_email_html(
            title=f"Welcome to {org.name}",
            badge_label="Workspace Active",
            badge_tone="success",
            greeting=f"Hi {auth.user.full_name},",
            intro=(
                f"You are now a member of {org.name} on Clausen. "
                "Sign in anytime to access your assigned contracts and workflows."
            ),
            details=[
                ("Workspace", org.name),
                ("Email", auth.user.email),
            ],
            cta_label="Go to Dashboard",
            cta_url=dashboard_url,
            note=(
                "Optional two-factor authentication (2FA) can be enabled "
                "anytime in Profile & Settings."
            ),
        ),
        text_body=(
            f"Welcome to {org.name} on Clausen, {auth.user.full_name}!\n\n"
            f"Open your dashboard:\n{dashboard_url}\n"
        ),
        organization_id=org.id,
        aggregate_type="organization_membership",
        aggregate_id=membership.id,
    )
    await record_audit_log(
        db,
        action="organization.invitation.accepted",
        resource_type="organization_membership",
        resource_id=membership.id,
        organization_id=org.id,
        actor_user_id=auth.user.id,
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
        request_id=auth.request_id,
    )
    await db.commit()

    return WorkspaceSummary(
        id=org.id,
        name=org.name,
        slug=org.slug,
        is_owner=membership.is_owner,
        membership_id=membership.id,
        status=org.status,
    )
