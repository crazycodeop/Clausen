import asyncio
import logging
from collections.abc import AsyncIterator
from uuid import UUID

from sqlalchemy import MetaData, text
from sqlalchemy.exc import DBAPIError, OperationalError
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import NullPool

from app.core.config import settings

logger = logging.getLogger(__name__)

NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    """Declarative base with deterministic constraint naming for Alembic."""

    metadata = MetaData(naming_convention=NAMING_CONVENTION)


def build_async_engine(database_url: str) -> AsyncEngine:
    """Create async SQLAlchemy 2.x engine tuned for free-tier limits and wake-from-sleep."""
    use_null_pool = settings.runtime_mode == "hosted_light" or "-pooler" in database_url
    is_postgres = database_url.startswith("postgresql")

    kwargs: dict = {
        "echo": False,
        "pool_pre_ping": True,
    }
    if is_postgres:
        kwargs["connect_args"] = {"connect_timeout": settings.db_connect_timeout}
    if use_null_pool:
        kwargs["poolclass"] = NullPool
    else:
        kwargs["pool_size"] = settings.db_pool_size
        kwargs["max_overflow"] = settings.db_max_overflow
        kwargs["pool_timeout"] = settings.db_pool_timeout
        kwargs["pool_recycle"] = settings.db_pool_recycle
    return create_async_engine(database_url, **kwargs)


engine: AsyncEngine = build_async_engine(settings.database_url)
async_session_factory = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


async def wait_for_db_ready(attempts: int | None = None) -> bool:
    """Reconnect gracefully when PostgreSQL wakes from inactivity/cold start."""
    max_attempts = attempts or max(1, settings.db_retry_attempts)
    delay = 0.5
    for attempt in range(1, max_attempts + 1):
        try:
            async with async_session_factory() as session:
                await session.execute(text("SELECT 1"))
            return True
        except (OperationalError, DBAPIError, OSError) as exc:
            logger.warning(
                "Database connection attempt %d/%d failed: %s",
                attempt,
                max_attempts,
                exc,
            )
            if attempt < max_attempts:
                await asyncio.sleep(delay)
                delay = min(delay * 2, 4.0)
    return False


async def get_db() -> AsyncIterator[AsyncSession]:
    """Yield an async database session scoped to a request."""
    async with async_session_factory() as session:
        try:
            yield session
        finally:
            await session.close()


async def set_tenant_context(session: AsyncSession, organization_id: UUID) -> None:
    """Bind transaction-local RLS tenant variable (safe for PgBouncer transaction pooling)."""
    await session.execute(
        text("SELECT set_config('app.current_organization_id', :org_id, true)"),
        {"org_id": str(organization_id)},
    )
