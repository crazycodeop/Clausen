from collections.abc import Callable
from uuid import UUID

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import TenantContext, get_tenant_context
from app.core.exceptions import AuthorizationError
from app.modules.rbac.evaluator import PermissionEvaluator


def require_permission(permission_code: str) -> Callable[..., TenantContext]:
    """FastAPI dependency enforcing an organization-scoped RBAC permission."""

    async def _dependency(
        ctx: TenantContext = Depends(get_tenant_context),
        db: AsyncSession = Depends(get_db),
    ) -> TenantContext:
        allowed = await PermissionEvaluator.has_permission(
            db,
            ctx=ctx,
            permission_code=permission_code,
        )
        if not allowed:
            raise AuthorizationError(
                f"Missing required permission: {permission_code}",
                code="PERMISSION_DENIED",
            )
        return ctx

    return _dependency


async def ensure_resource_permission(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    permission_code: str,
    resource_type: str,
    resource_id: UUID,
    resource_department_id: UUID | None = None,
) -> None:
    """Enforce resource-aware RBAC + ACL evaluation inside domain services."""
    allowed = await PermissionEvaluator.has_permission(
        db,
        ctx=ctx,
        permission_code=permission_code,
        resource_type=resource_type,
        resource_id=resource_id,
        resource_department_id=resource_department_id,
    )
    if not allowed:
        raise AuthorizationError(
            f"Missing required permission '{permission_code}' for {resource_type}.",
            code="PERMISSION_DENIED",
        )
