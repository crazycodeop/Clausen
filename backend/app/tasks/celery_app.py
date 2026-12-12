from celery import Celery

from app.core.config import settings

celery_app = Celery(
    "pactforge_clm",
    broker=settings.celery_broker_url,
    backend=settings.celery_result_backend,
)

celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="UTC",
    enable_utc=True,
    task_acks_late=True,
    worker_prefetch_multiplier=1,
    broker_connection_retry_on_startup=True,
)


@celery_app.task(name="app.tasks.ping")
def ping() -> dict[str, str]:
    """Lightweight worker health check task."""
    return {"status": "pong", "runtime_mode": settings.runtime_mode}


@celery_app.task(name="app.tasks.drain_jobs")
def drain_jobs() -> dict[str, int]:
    """Run outbox, SLA escalation, and renewal sweep cycle inside Celery worker."""
    import asyncio

    from app.core.database import async_session_factory
    from app.modules.outbox.drainer import run_drain_cycle

    async def _run() -> dict[str, int]:
        async with async_session_factory() as db:
            return await run_drain_cycle(db)

    return asyncio.run(_run())
