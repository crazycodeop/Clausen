from typing import Any

from fastapi import APIRouter, status
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.core.config import settings
from app.core.database import async_session_factory
from app.core.redis import check_redis_health
from app.core.storage import check_storage_health

router = APIRouter(tags=["System & Health"])


async def check_database_health() -> tuple[bool, str | None]:
    """Execute a lightweight SELECT 1 against PostgreSQL."""
    try:
        async with async_session_factory() as session:
            await session.execute(text("SELECT 1"))
        return True, None
    except Exception as exc:
        return False, str(exc)


@router.get("/health", status_code=status.HTTP_200_OK)
async def liveness() -> dict[str, Any]:
    """Fast liveness probe without downstream dependency calls."""
    return {
        "status": "ok",
        "service": settings.app_name,
        "environment": settings.environment,
        "runtime_mode": settings.runtime_mode,
        "capabilities": {
            "celery_workers": settings.is_celery_enabled,
            "redis_enabled": settings.is_redis_configured,
            "heavy_doc_processing": settings.capability_heavy_doc_processing,
            "storage_backend": settings.storage_backend,
            "ai_default_llm_provider": settings.ai_default_llm_provider,
            "ai_embedding_configured": bool(settings.ai_default_embedding_provider),
        },
    }


@router.get("/health/ready")
async def readiness() -> JSONResponse:
    """Readiness probe verifying PostgreSQL, Object Storage, and optional Redis."""
    db_ok, db_err = await check_database_health()
    redis_ok, redis_info = await check_redis_health()
    storage_ok, storage_err = await check_storage_health()

    all_ready = db_ok and storage_ok and (redis_ok if settings.is_redis_configured else True)
    redis_check: dict[str, Any] = (
        {"ok": True, "skipped": True, "status": "deferred"}
        if not settings.is_redis_configured
        else {"ok": redis_ok, "error": redis_info}
    )

    payload = {
        "status": "ready" if all_ready else "degraded",
        "checks": {
            "database": {"ok": db_ok, "error": db_err},
            "redis": redis_check,
            "storage": {"ok": storage_ok, "error": storage_err},
        },
    }
    return JSONResponse(
        status_code=status.HTTP_200_OK if all_ready else status.HTTP_503_SERVICE_UNAVAILABLE,
        content=payload,
    )
