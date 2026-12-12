from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import TenantContext
from app.modules.organizations.models import DepartmentMembership
from app.modules.rbac.catalog import ALL_PERMISSION_CODES
from app.modules.rbac.models import (
    Permission,
    ResourcePermission,
    RolePermission,
    UserRoleAssignment,
)


class PermissionEvaluator:
    """Centralized deterministic RBAC + Resource ACL evaluator."""

    @staticmethod
    async def get_effective_permissions(
        db: AsyncSession,
        *,
        ctx: TenantContext,
    ) -> tuple[set[str], bool]:
        """Return (org_wide_or_any_role_permissions, is_full_org_admin)."""
        if ctx.membership.status != "active":
            return set(), False
        if ctx.is_owner:
            return set(ALL_PERMISSION_CODES), True

        stmt = (
            select(Permission.code)
            .join(RolePermission, RolePermission.permission_id == Permission.id)
            .join(
                UserRoleAssignment,
                (UserRoleAssignment.role_id == RolePermission.role_id)
                & (UserRoleAssignment.organization_id == RolePermission.organization_id),
            )
            .where(
                UserRoleAssignment.organization_id == ctx.organization_id,
                UserRoleAssignment.membership_id == ctx.membership_id,
            )
        )
        codes = set((await db.execute(stmt)).scalars().all())
        return codes, False

    @staticmethod
    async def has_permission(
        db: AsyncSession,
        *,
        ctx: TenantContext,
        permission_code: str,
        resource_type: str | None = None,
        resource_id: UUID | None = None,
        resource_department_id: UUID | None = None,
    ) -> bool:
        """Evaluate permission with resource deny > allow > org/dept role > default deny."""
        if ctx.membership.status != "active":
            return False
        if ctx.is_owner:
            return True

        assignments = (
            (
                await db.execute(
                    select(UserRoleAssignment).where(
                        UserRoleAssignment.organization_id == ctx.organization_id,
                        UserRoleAssignment.membership_id == ctx.membership_id,
                    )
                )
            )
            .scalars()
            .all()
        )
        role_ids = [a.role_id for a in assignments]

        dept_ids = list(
            (
                await db.execute(
                    select(DepartmentMembership.department_id).where(
                        DepartmentMembership.organization_id == ctx.organization_id,
                        DepartmentMembership.membership_id == ctx.membership_id,
                    )
                )
            )
            .scalars()
            .all()
        )

        # 1. Explicit Resource ACL overrides (deny always wins over allow)
        if resource_type and resource_id:
            now = datetime.now(UTC)
            subject_filters = [
                (ResourcePermission.subject_type == "user")
                & (ResourcePermission.subject_id == ctx.user_id)
            ]
            if dept_ids:
                subject_filters.append(
                    (ResourcePermission.subject_type == "department")
                    & (ResourcePermission.subject_id.in_(dept_ids))
                )
            if role_ids:
                subject_filters.append(
                    (ResourcePermission.subject_type == "role")
                    & (ResourcePermission.subject_id.in_(role_ids))
                )

            acl_stmt = select(ResourcePermission.effect).where(
                ResourcePermission.organization_id == ctx.organization_id,
                ResourcePermission.resource_type == resource_type,
                ResourcePermission.resource_id == resource_id,
                ResourcePermission.permission_code == permission_code,
                or_(
                    ResourcePermission.expires_at.is_(None),
                    ResourcePermission.expires_at > now,
                ),
                or_(*subject_filters),
            )
            effects = set((await db.execute(acl_stmt)).scalars().all())
            if "deny" in effects:
                return False
            if "allow" in effects:
                return True

        if not assignments:
            return False

        # 2. Org-wide or matching department-scoped role assignments
        applicable_role_ids: list[UUID] = []
        for assignment in assignments:
            if (
                assignment.department_id is None
                or resource_id is None
                or (
                    resource_department_id is not None
                    and assignment.department_id == resource_department_id
                )
            ):
                applicable_role_ids.append(assignment.role_id)

        if not applicable_role_ids:
            return False

        perm_stmt = (
            select(Permission.id)
            .join(RolePermission, RolePermission.permission_id == Permission.id)
            .where(
                RolePermission.organization_id == ctx.organization_id,
                RolePermission.role_id.in_(applicable_role_ids),
                Permission.code == permission_code,
            )
            .limit(1)
        )
        return (await db.execute(perm_stmt)).scalar_one_or_none() is not None
