import re
from uuid import UUID

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import TenantContext
from app.core.exceptions import AppError, AuthorizationError, ConflictError, NotFoundError
from app.modules.audit.service import record_audit_log
from app.modules.organizations.models import Department, OrganizationMembership
from app.modules.rbac.catalog import DEFAULT_ROLE_TEMPLATES, PERMISSION_CATALOG
from app.modules.rbac.evaluator import PermissionEvaluator
from app.modules.rbac.models import (
    Permission,
    ResourcePermission,
    Role,
    RolePermission,
    UserRoleAssignment,
)
from app.modules.rbac.schemas import (
    PermissionItem,
    ResourcePermissionCreateRequest,
    ResourcePermissionItem,
    RoleAssignmentCreateRequest,
    RoleAssignmentItem,
    RoleCreateRequest,
    RoleItem,
    RoleUpdateRequest,
)


def _slugify_role(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")[:90] or "custom_role"


async def ensure_permission_catalog_seeded(db: AsyncSession) -> dict[str, Permission]:
    """Ensure all canonical permissions exist in `permissions` table."""
    existing = (await db.execute(select(Permission))).scalars().all()
    by_code = {p.code: p for p in existing}

    created = False
    for code, module, resource, action, desc in PERMISSION_CATALOG:
        if code not in by_code:
            perm = Permission(
                code=code,
                module=module,
                resource=resource,
                action=action,
                description=desc,
            )
            db.add(perm)
            by_code[code] = perm
            created = True

    if created:
        await db.flush()
    return by_code


async def seed_organization_roles(
    db: AsyncSession,
    *,
    organization_id: UUID,
    owner_membership: OrganizationMembership | None = None,
) -> dict[str, Role]:
    """Seed default system roles for an organization and bind owner role."""
    perms_by_code = await ensure_permission_catalog_seeded(db)
    existing_roles = (
        (await db.execute(select(Role).where(Role.organization_id == organization_id)))
        .scalars()
        .all()
    )
    roles_by_slug = {r.slug: r for r in existing_roles}

    for tmpl in DEFAULT_ROLE_TEMPLATES:
        role = roles_by_slug.get(tmpl["slug"])
        if not role:
            role = Role(
                organization_id=organization_id,
                name=tmpl["name"],
                slug=tmpl["slug"],
                description=tmpl["description"],
                is_system=True,
            )
            db.add(role)
            await db.flush()
            roles_by_slug[role.slug] = role

            for code in tmpl["permissions"]:
                perm = perms_by_code.get(code)
                if perm:
                    db.add(
                        RolePermission(
                            organization_id=organization_id,
                            role_id=role.id,
                            permission_id=perm.id,
                        )
                    )

    if owner_membership and "owner" in roles_by_slug:
        owner_role = roles_by_slug["owner"]
        existing_assign = (
            await db.execute(
                select(UserRoleAssignment.id).where(
                    UserRoleAssignment.organization_id == organization_id,
                    UserRoleAssignment.membership_id == owner_membership.id,
                    UserRoleAssignment.role_id == owner_role.id,
                    UserRoleAssignment.department_id.is_(None),
                )
            )
        ).scalar_one_or_none()
        if not existing_assign:
            db.add(
                UserRoleAssignment(
                    organization_id=organization_id,
                    membership_id=owner_membership.id,
                    role_id=owner_role.id,
                    department_id=None,
                    assigned_by_user_id=owner_membership.user_id,
                )
            )

    await db.flush()
    return roles_by_slug


async def assign_roles_to_membership(
    db: AsyncSession,
    *,
    organization_id: UUID,
    membership_id: UUID,
    role_ids: list[UUID],
    assigned_by_user_id: UUID | None = None,
) -> None:
    """Assign org-wide roles to a membership (e.g., on invitation acceptance)."""
    valid_roles = set(
        (
            await db.execute(
                select(Role.id).where(
                    Role.organization_id == organization_id,
                    Role.id.in_(role_ids),
                )
            )
        )
        .scalars()
        .all()
    )
    for role_id in valid_roles:
        exists = (
            await db.execute(
                select(UserRoleAssignment.id).where(
                    UserRoleAssignment.organization_id == organization_id,
                    UserRoleAssignment.membership_id == membership_id,
                    UserRoleAssignment.role_id == role_id,
                    UserRoleAssignment.department_id.is_(None),
                )
            )
        ).scalar_one_or_none()
        if not exists:
            db.add(
                UserRoleAssignment(
                    organization_id=organization_id,
                    membership_id=membership_id,
                    role_id=role_id,
                    department_id=None,
                    assigned_by_user_id=assigned_by_user_id,
                )
            )
    await db.flush()


async def list_permissions(db: AsyncSession) -> list[PermissionItem]:
    await ensure_permission_catalog_seeded(db)
    rows = (await db.execute(select(Permission).order_by(Permission.code.asc()))).scalars().all()
    return [
        PermissionItem(
            id=p.id,
            code=p.code,
            module=p.module,
            resource=p.resource,
            action=p.action,
            description=p.description,
        )
        for p in rows
    ]


async def _role_item(db: AsyncSession, role: Role) -> RoleItem:
    codes = list(
        (
            await db.execute(
                select(Permission.code)
                .join(RolePermission, RolePermission.permission_id == Permission.id)
                .where(
                    RolePermission.organization_id == role.organization_id,
                    RolePermission.role_id == role.id,
                )
                .order_by(Permission.code.asc())
            )
        )
        .scalars()
        .all()
    )
    return RoleItem(
        id=role.id,
        organization_id=role.organization_id,
        name=role.name,
        slug=role.slug,
        description=role.description,
        is_system=role.is_system,
        permission_codes=codes,
        created_at=role.created_at,
    )


async def list_roles(db: AsyncSession, *, ctx: TenantContext) -> list[RoleItem]:
    roles = (
        (
            await db.execute(
                select(Role)
                .where(Role.organization_id == ctx.organization_id)
                .order_by(Role.is_system.desc(), Role.name.asc())
            )
        )
        .scalars()
        .all()
    )
    return [await _role_item(db, r) for r in roles]


async def get_role(db: AsyncSession, *, ctx: TenantContext, role_id: UUID) -> RoleItem:
    role = (
        await db.execute(
            select(Role).where(
                Role.id == role_id,
                Role.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not role:
        raise NotFoundError("Role not found.")
    return await _role_item(db, role)


async def create_role(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    payload: RoleCreateRequest,
) -> RoleItem:
    slug = payload.slug.strip().lower() if payload.slug else _slugify_role(payload.name)
    exists = (
        await db.execute(
            select(Role.id).where(
                Role.organization_id == ctx.organization_id,
                Role.slug == slug,
            )
        )
    ).scalar_one_or_none()
    if exists:
        raise ConflictError(f"Role with slug '{slug}' already exists.")

    perms_by_code = await ensure_permission_catalog_seeded(db)
    requested_codes = set(payload.permission_codes)
    unknown = requested_codes - set(perms_by_code.keys())
    if unknown:
        raise AppError(f"Unknown permission codes: {', '.join(sorted(unknown))}")

    # Prevent privilege escalation: non-owners cannot grant permissions they do not possess.
    if not ctx.is_owner:
        actor_perms, _ = await PermissionEvaluator.get_effective_permissions(db, ctx=ctx)
        disallowed = requested_codes - actor_perms
        if disallowed:
            raise AuthorizationError(
                f"Cannot grant permissions you do not possess: {', '.join(sorted(disallowed))}",
                code="PRIVILEGE_ESCALATION_DENIED",
            )

    role = Role(
        organization_id=ctx.organization_id,
        name=payload.name.strip(),
        slug=slug,
        description=payload.description,
        is_system=False,
    )
    db.add(role)
    await db.flush()

    for code in set(payload.permission_codes):
        db.add(
            RolePermission(
                organization_id=ctx.organization_id,
                role_id=role.id,
                permission_id=perms_by_code[code].id,
            )
        )

    await record_audit_log(
        db,
        action="rbac.role.created",
        resource_type="role",
        resource_id=role.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        ip_address=ctx.ip_address,
        user_agent=ctx.user_agent,
        request_id=ctx.request_id,
        after_state={"name": role.name, "permissions": sorted(set(payload.permission_codes))},
    )
    await db.commit()
    return await _role_item(db, role)


async def update_role(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    role_id: UUID,
    payload: RoleUpdateRequest,
) -> RoleItem:
    role = (
        await db.execute(
            select(Role).where(Role.id == role_id, Role.organization_id == ctx.organization_id)
        )
    ).scalar_one_or_none()
    if not role:
        raise NotFoundError("Role not found.")
    if role.is_system and not ctx.is_owner:
        raise AuthorizationError(
            "Only workspace owners can modify system roles.",
            code="SYSTEM_ROLE_PROTECTED",
        )
    if payload.name is not None:
        role.name = payload.name.strip()
    if payload.description is not None:
        role.description = payload.description
    await db.commit()
    await db.refresh(role)
    return await _role_item(db, role)


async def set_role_permissions(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    role_id: UUID,
    permission_codes: list[str],
) -> RoleItem:
    role = (
        await db.execute(
            select(Role).where(Role.id == role_id, Role.organization_id == ctx.organization_id)
        )
    ).scalar_one_or_none()
    if not role:
        raise NotFoundError("Role not found.")
    if role.slug == "owner":
        raise AppError("Owner role permissions cannot be restricted.")
    if role.is_system and not ctx.is_owner:
        raise AuthorizationError(
            "Only workspace owners can modify system role permissions.",
            code="SYSTEM_ROLE_PROTECTED",
        )

    perms_by_code = await ensure_permission_catalog_seeded(db)
    requested_codes = set(permission_codes)
    unknown = requested_codes - set(perms_by_code.keys())
    if unknown:
        raise AppError(f"Unknown permission codes: {', '.join(sorted(unknown))}")

    if not ctx.is_owner:
        actor_perms, _ = await PermissionEvaluator.get_effective_permissions(db, ctx=ctx)
        disallowed = requested_codes - actor_perms
        if disallowed:
            raise AuthorizationError(
                f"Cannot grant permissions you do not possess: {', '.join(sorted(disallowed))}",
                code="PRIVILEGE_ESCALATION_DENIED",
            )

    await db.execute(
        delete(RolePermission).where(
            RolePermission.organization_id == ctx.organization_id,
            RolePermission.role_id == role.id,
        )
    )
    for code in set(permission_codes):
        db.add(
            RolePermission(
                organization_id=ctx.organization_id,
                role_id=role.id,
                permission_id=perms_by_code[code].id,
            )
        )

    await record_audit_log(
        db,
        action="rbac.role.permissions_updated",
        resource_type="role",
        resource_id=role.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        ip_address=ctx.ip_address,
        user_agent=ctx.user_agent,
        request_id=ctx.request_id,
        after_state={"permissions": sorted(set(permission_codes))},
    )
    await db.commit()
    return await _role_item(db, role)


async def delete_role(db: AsyncSession, *, ctx: TenantContext, role_id: UUID) -> None:
    role = (
        await db.execute(
            select(Role).where(Role.id == role_id, Role.organization_id == ctx.organization_id)
        )
    ).scalar_one_or_none()
    if not role:
        raise NotFoundError("Role not found.")
    if role.is_system:
        raise AppError("System roles cannot be deleted.")
    await db.delete(role)
    await db.commit()


async def list_assignments(db: AsyncSession, *, ctx: TenantContext) -> list[RoleAssignmentItem]:
    rows = (
        await db.execute(
            select(UserRoleAssignment, Role.name)
            .join(Role, Role.id == UserRoleAssignment.role_id)
            .where(UserRoleAssignment.organization_id == ctx.organization_id)
            .order_by(UserRoleAssignment.created_at.desc())
        )
    ).all()
    return [
        RoleAssignmentItem(
            id=ura.id,
            organization_id=ura.organization_id,
            membership_id=ura.membership_id,
            role_id=ura.role_id,
            role_name=role_name,
            department_id=ura.department_id,
            created_at=ura.created_at,
        )
        for ura, role_name in rows
    ]


async def create_assignment(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    payload: RoleAssignmentCreateRequest,
) -> RoleAssignmentItem:
    member = (
        await db.execute(
            select(OrganizationMembership).where(
                OrganizationMembership.id == payload.membership_id,
                OrganizationMembership.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not member:
        raise NotFoundError("Member not found in this organization.")

    role = (
        await db.execute(
            select(Role).where(
                Role.id == payload.role_id,
                Role.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not role:
        raise NotFoundError("Role not found in this organization.")

    # Prevent non-owners from escalating privileges by assigning a role above their own permissions.
    if not ctx.is_owner:
        if role.slug == "owner":
            raise AuthorizationError(
                "Only workspace owners can assign the Owner role.",
                code="PRIVILEGE_ESCALATION_DENIED",
            )
        role_perms = set(
            (
                await db.execute(
                    select(Permission.code)
                    .join(RolePermission, RolePermission.permission_id == Permission.id)
                    .where(
                        RolePermission.organization_id == ctx.organization_id,
                        RolePermission.role_id == role.id,
                    )
                )
            )
            .scalars()
            .all()
        )
        actor_perms, _ = await PermissionEvaluator.get_effective_permissions(db, ctx=ctx)
        disallowed = role_perms - actor_perms
        if disallowed:
            raise AuthorizationError(
                f"Cannot assign a role containing permissions you do not possess: {', '.join(sorted(disallowed))}",
                code="PRIVILEGE_ESCALATION_DENIED",
            )

    if payload.department_id:
        dept = (
            await db.execute(
                select(Department).where(
                    Department.id == payload.department_id,
                    Department.organization_id == ctx.organization_id,
                )
            )
        ).scalar_one_or_none()
        if not dept:
            raise NotFoundError("Department not found in this organization.")

    existing = (
        await db.execute(
            select(UserRoleAssignment).where(
                UserRoleAssignment.organization_id == ctx.organization_id,
                UserRoleAssignment.membership_id == payload.membership_id,
                UserRoleAssignment.role_id == payload.role_id,
                UserRoleAssignment.department_id == payload.department_id
                if payload.department_id is not None
                else UserRoleAssignment.department_id.is_(None),
            )
        )
    ).scalar_one_or_none()
    if existing:
        raise ConflictError("This role assignment already exists.")

    ura = UserRoleAssignment(
        organization_id=ctx.organization_id,
        membership_id=payload.membership_id,
        role_id=payload.role_id,
        department_id=payload.department_id,
        assigned_by_user_id=ctx.user_id,
    )
    db.add(ura)
    await db.flush()

    await record_audit_log(
        db,
        action="rbac.assignment.created",
        resource_type="user_role_assignment",
        resource_id=ura.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        ip_address=ctx.ip_address,
        user_agent=ctx.user_agent,
        request_id=ctx.request_id,
        after_state={
            "membership_id": str(payload.membership_id),
            "role_id": str(payload.role_id),
            "department_id": str(payload.department_id) if payload.department_id else None,
        },
    )
    await db.commit()
    return RoleAssignmentItem(
        id=ura.id,
        organization_id=ura.organization_id,
        membership_id=ura.membership_id,
        role_id=ura.role_id,
        role_name=role.name,
        department_id=ura.department_id,
        created_at=ura.created_at,
    )


async def delete_assignment(db: AsyncSession, *, ctx: TenantContext, assignment_id: UUID) -> None:
    ura = (
        await db.execute(
            select(UserRoleAssignment).where(
                UserRoleAssignment.id == assignment_id,
                UserRoleAssignment.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not ura:
        raise NotFoundError("Role assignment not found.")
    await db.delete(ura)
    await db.commit()


async def list_resource_permissions(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    resource_type: str | None = None,
    resource_id: UUID | None = None,
) -> list[ResourcePermissionItem]:
    stmt = select(ResourcePermission).where(
        ResourcePermission.organization_id == ctx.organization_id
    )
    if resource_type:
        stmt = stmt.where(ResourcePermission.resource_type == resource_type)
    if resource_id:
        stmt = stmt.where(ResourcePermission.resource_id == resource_id)
    rows = (await db.execute(stmt.order_by(ResourcePermission.created_at.desc()))).scalars().all()
    return [
        ResourcePermissionItem(
            id=r.id,
            organization_id=r.organization_id,
            resource_type=r.resource_type,
            resource_id=r.resource_id,
            subject_type=r.subject_type,
            subject_id=r.subject_id,
            permission_code=r.permission_code,
            effect=r.effect,
            expires_at=r.expires_at,
            created_at=r.created_at,
        )
        for r in rows
    ]


async def create_resource_permission(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    payload: ResourcePermissionCreateRequest,
) -> ResourcePermissionItem:
    perms_by_code = await ensure_permission_catalog_seeded(db)
    if payload.permission_code not in perms_by_code:
        raise AppError(f"Unknown permission code: {payload.permission_code}")

    acl = ResourcePermission(
        organization_id=ctx.organization_id,
        resource_type=payload.resource_type,
        resource_id=payload.resource_id,
        subject_type=payload.subject_type,
        subject_id=payload.subject_id,
        permission_code=payload.permission_code,
        effect=payload.effect,
        granted_by_user_id=ctx.user_id,
        expires_at=payload.expires_at,
    )
    db.add(acl)
    await db.flush()
    await record_audit_log(
        db,
        action="rbac.resource_acl.created",
        resource_type=payload.resource_type,
        resource_id=payload.resource_id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        after_state={
            "subject_type": payload.subject_type,
            "subject_id": str(payload.subject_id),
            "permission_code": payload.permission_code,
            "effect": payload.effect,
        },
    )
    await db.commit()
    return ResourcePermissionItem(
        id=acl.id,
        organization_id=acl.organization_id,
        resource_type=acl.resource_type,
        resource_id=acl.resource_id,
        subject_type=acl.subject_type,
        subject_id=acl.subject_id,
        permission_code=acl.permission_code,
        effect=acl.effect,
        expires_at=acl.expires_at,
        created_at=acl.created_at,
    )


async def delete_resource_permission(db: AsyncSession, *, ctx: TenantContext, acl_id: UUID) -> None:
    acl = (
        await db.execute(
            select(ResourcePermission).where(
                ResourcePermission.id == acl_id,
                ResourcePermission.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not acl:
        raise NotFoundError("Resource ACL entry not found.")
    await db.delete(acl)
    await db.commit()
