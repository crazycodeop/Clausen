from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import TenantContext, get_tenant_context
from app.modules.notifications import service as notif_service
from app.modules.rbac.deps import require_permission

router = APIRouter(prefix="/notifications", tags=["Notifications"])


class PreferenceItemInput(BaseModel):
    event_type: str
    in_app_enabled: bool = True
    email_enabled: bool = True


@router.get("")
async def list_notifications(
    ctx: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await notif_service.list_notifications(db, ctx=ctx)


@router.post("/{notification_id}/read")
async def mark_read(
    notification_id: UUID,
    ctx: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await notif_service.mark_read(db, ctx=ctx, notification_id=notification_id)


@router.post("/read-all")
async def mark_all_read(
    ctx: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await notif_service.mark_all_read(db, ctx=ctx)


@router.get("/preferences")
async def get_preferences(
    ctx: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    return await notif_service.list_preferences(db, ctx=ctx)


@router.put("/preferences")
async def put_preferences(
    payload: list[PreferenceItemInput],
    ctx: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    return await notif_service.update_preferences(
        db, ctx=ctx, items=[p.model_dump() for p in payload]
    )


@router.get("/delivery-logs")
async def get_delivery_logs(
    ctx: TenantContext = Depends(require_permission("audit:log:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    return await notif_service.list_delivery_logs(db, ctx=ctx)
