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
            "heavy_doc_processing": settings.capability_heavy_doc_processing,
            "ai_default_llm_provider": settings.ai_default_llm_provider,
            "ai_embedding_configured": bool(settings.ai_default_embedding_provider),
        },
    }


@router.get("/health/ready")
async def readiness() -> JSONResponse:
    """Readiness probe verifying PostgreSQL, Redis, and Object Storage."""
    db_ok, db_err = await check_database_health()
    redis_ok, redis_err = await check_redis_health()
    storage_ok, storage_err = await check_storage_health()

    all_ready = db_ok and redis_ok and storage_ok
    payload = {
        "status": "ready" if all_ready else "degraded",
        "checks": {
            "database": {"ok": db_ok, "error": db_err},
            "redis": {"ok": redis_ok, "error": redis_err},
            "storage": {"ok": storage_ok, "error": storage_err},
        },
    }
    return JSONResponse(
        status_code=status.HTTP_200_OK if all_ready else status.HTTP_503_SERVICE_UNAVAILABLE,
        content=payload,
    )
