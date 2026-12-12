from uuid import UUID

from sqlalchemy import Select, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import TenantContext
from app.core.exceptions import NotFoundError


class TenantRepository[ModelT]:
    """Base repository enforcing organization_id scoping on every query."""

    model: type[ModelT]

    def __init__(self, db: AsyncSession, ctx: TenantContext) -> None:
        self.db = db
        self.ctx = ctx

    def _base_query(self) -> Select[tuple[ModelT]]:
        return select(self.model).where(
            self.model.organization_id == self.ctx.organization_id  # type: ignore[attr-defined]
        )

    async def get_by_id(self, entity_id: UUID) -> ModelT | None:
        stmt = self._base_query().where(
            self.model.id == entity_id  # type: ignore[attr-defined]
        )
        return (await self.db.execute(stmt)).scalar_one_or_none()

    async def get_or_404(self, entity_id: UUID, message: str = "Resource not found.") -> ModelT:
        obj = await self.get_by_id(entity_id)
        if obj is None:
            raise NotFoundError(message)
        return obj
