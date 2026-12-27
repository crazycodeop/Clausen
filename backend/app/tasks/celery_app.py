from celery import Celery

from app.core.config import settings

celery_app = Celery(
    "clausen",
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


@celery_app.task(
    name="app.tasks.render_document_version_pdf",
    bind=True,
    max_retries=2,
    default_retry_delay=10,
)
def render_document_version_pdf(self, version_id: str) -> dict[str, str | int | None]:
    """Render and cache the canonical PDF for a DocumentVersion via LibreOffice."""
    import asyncio
    from uuid import UUID

    from sqlalchemy import text

    from app.core.database import async_session_factory
    from app.modules.documents.models import DocumentVersion
    from app.modules.documents.pdf_render import ensure_version_rendered_pdf

    async def _run() -> dict[str, str | int | None]:
        async with async_session_factory() as db:
            await db.execute(text("SELECT set_config('app.is_superadmin', 'true', true)"))
            ver = await db.get(DocumentVersion, UUID(version_id))
            if not ver:
                return {"status": "missing", "version_id": version_id}
            try:
                pdf_bytes = await ensure_version_rendered_pdf(db, ver, force=False)
                await db.commit()
                return {
                    "status": ver.rendered_pdf_status,
                    "version_id": version_id,
                    "pages": ver.rendered_pdf_page_count,
                    "bytes": len(pdf_bytes) if pdf_bytes else 0,
                }
            except Exception as exc:
                await db.commit()
                raise exc

    try:
        return asyncio.run(_run())
    except Exception as exc:
        raise self.retry(exc=exc) from exc
