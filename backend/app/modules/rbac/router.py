from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import TenantContext, get_tenant_context
from app.modules.rbac import service as rbac_service
from app.modules.rbac.deps import require_permission
from app.modules.rbac.evaluator import PermissionEvaluator
from app.modules.rbac.schemas import (
    MyPermissionsResponse,
    PermissionItem,
    ResourcePermissionCreateRequest,
    ResourcePermissionItem,
    RoleAssignmentCreateRequest,
    RoleAssignmentItem,
    RoleCreateRequest,
    RoleItem,
    RolePermissionsUpdateRequest,
    RoleUpdateRequest,
)

router = APIRouter(prefix="/rbac", tags=["RBAC & Permissions"])


@router.get("/permissions", response_model=list[PermissionItem])
async def list_permissions(
    _: TenantContext = Depends(require_permission("rbac:role:read")),
    db: AsyncSession = Depends(get_db),
) -> list[PermissionItem]:
    return await rbac_service.list_permissions(db)


@router.get("/my-permissions", response_model=MyPermissionsResponse)
async def get_my_permissions(
    ctx: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_db),
) -> MyPermissionsResponse:
    codes, is_owner = await PermissionEvaluator.get_effective_permissions(db, ctx=ctx)
    return MyPermissionsResponse(is_owner=is_owner, permissions=sorted(codes))


@router.get("/roles", response_model=list[RoleItem])
async def list_roles(
    ctx: TenantContext = Depends(require_permission("rbac:role:read")),
    db: AsyncSession = Depends(get_db),
) -> list[RoleItem]:
    return await rbac_service.list_roles(db, ctx=ctx)


@router.post("/roles", response_model=RoleItem, status_code=status.HTTP_201_CREATED)
async def create_role(
    payload: RoleCreateRequest,
    ctx: TenantContext = Depends(require_permission("rbac:role:manage")),
    db: AsyncSession = Depends(get_db),
) -> RoleItem:
    return await rbac_service.create_role(db, ctx=ctx, payload=payload)


@router.get("/roles/{role_id}", response_model=RoleItem)
async def get_role(
    role_id: UUID,
    ctx: TenantContext = Depends(require_permission("rbac:role:read")),
    db: AsyncSession = Depends(get_db),
) -> RoleItem:
    return await rbac_service.get_role(db, ctx=ctx, role_id=role_id)


@router.patch("/roles/{role_id}", response_model=RoleItem)
async def update_role(
    role_id: UUID,
    payload: RoleUpdateRequest,
    ctx: TenantContext = Depends(require_permission("rbac:role:manage")),
    db: AsyncSession = Depends(get_db),
) -> RoleItem:
    return await rbac_service.update_role(db, ctx=ctx, role_id=role_id, payload=payload)


@router.put("/roles/{role_id}/permissions", response_model=RoleItem)
async def set_role_permissions(
    role_id: UUID,
    payload: RolePermissionsUpdateRequest,
    ctx: TenantContext = Depends(require_permission("rbac:role:manage")),
    db: AsyncSession = Depends(get_db),
) -> RoleItem:
    return await rbac_service.set_role_permissions(
        db, ctx=ctx, role_id=role_id, permission_codes=payload.permission_codes
    )


@router.delete("/roles/{role_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_role(
    role_id: UUID,
    ctx: TenantContext = Depends(require_permission("rbac:role:manage")),
    db: AsyncSession = Depends(get_db),
) -> None:
    await rbac_service.delete_role(db, ctx=ctx, role_id=role_id)


@router.get("/assignments", response_model=list[RoleAssignmentItem])
async def list_assignments(
    ctx: TenantContext = Depends(require_permission("rbac:role:read")),
    db: AsyncSession = Depends(get_db),
) -> list[RoleAssignmentItem]:
    return await rbac_service.list_assignments(db, ctx=ctx)


@router.post(
    "/assignments",
    response_model=RoleAssignmentItem,
    status_code=status.HTTP_201_CREATED,
)
async def create_assignment(
    payload: RoleAssignmentCreateRequest,
    ctx: TenantContext = Depends(require_permission("rbac:role:manage")),
    db: AsyncSession = Depends(get_db),
) -> RoleAssignmentItem:
    return await rbac_service.create_assignment(db, ctx=ctx, payload=payload)


@router.delete("/assignments/{assignment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_assignment(
    assignment_id: UUID,
    ctx: TenantContext = Depends(require_permission("rbac:role:manage")),
    db: AsyncSession = Depends(get_db),
) -> None:
    await rbac_service.delete_assignment(db, ctx=ctx, assignment_id=assignment_id)


@router.get("/resource-permissions", response_model=list[ResourcePermissionItem])
async def list_resource_permissions(
    resource_type: str | None = Query(default=None),
    resource_id: UUID | None = Query(default=None),
    ctx: TenantContext = Depends(require_permission("rbac:role:read")),
    db: AsyncSession = Depends(get_db),
) -> list[ResourcePermissionItem]:
    return await rbac_service.list_resource_permissions(
        db, ctx=ctx, resource_type=resource_type, resource_id=resource_id
    )


@router.post(
    "/resource-permissions",
    response_model=ResourcePermissionItem,
    status_code=status.HTTP_201_CREATED,
)
async def create_resource_permission(
    payload: ResourcePermissionCreateRequest,
    ctx: TenantContext = Depends(require_permission("rbac:role:manage")),
    db: AsyncSession = Depends(get_db),
) -> ResourcePermissionItem:
    return await rbac_service.create_resource_permission(db, ctx=ctx, payload=payload)


@router.delete("/resource-permissions/{acl_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_resource_permission(
    acl_id: UUID,
    ctx: TenantContext = Depends(require_permission("rbac:role:manage")),
    db: AsyncSession = Depends(get_db),
) -> None:
    await rbac_service.delete_resource_permission(db, ctx=ctx, acl_id=acl_id)
