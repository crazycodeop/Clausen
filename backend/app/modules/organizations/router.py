from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import AuthContext, TenantContext, get_current_auth
from app.modules.auth.schemas import WorkspaceSummary
from app.modules.organizations import service as org_service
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
