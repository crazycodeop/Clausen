from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.audit.models import AuditLog


async def record_audit_log(
    db: AsyncSession,
    *,
    action: str,
    resource_type: str,
    organization_id: UUID | None = None,
    actor_user_id: UUID | None = None,
    actor_type: str = "user",
    resource_id: UUID | None = None,
    ip_address: str | None = None,
    user_agent: str | None = None,
    request_id: str | None = None,
    before_state: dict[str, Any] | None = None,
    after_state: dict[str, Any] | None = None,
    metadata: dict[str, Any] | None = None,
) -> AuditLog:
    """Append an immutable audit log record within the current DB transaction."""
    entry = AuditLog(
        organization_id=organization_id,
        actor_user_id=actor_user_id,
        actor_type=actor_type,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        ip_address=ip_address,
        user_agent=user_agent,
        request_id=request_id,
        before_state=before_state,
        after_state=after_state,
        metadata_json=metadata or {},
    )
    db.add(entry)
    await db.flush()
    return entry
