"""PostgreSQL-backed durable background job queue (Redis/Celery optional)."""

import logging
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import uuid7
from app.modules.outbox.models import BackgroundJob

logger = logging.getLogger(__name__)

DEFAULT_STALE_LOCK_MINUTES = 15


async def enqueue_job(
    db: AsyncSession,
    *,
    job_type: str,
    payload: dict[str, Any] | None = None,
    organization_id: UUID | None = None,
    idempotency_key: str | None = None,
    max_attempts: int = 3,
    run_after: datetime | None = None,
) -> BackgroundJob | None:
    """Persist an idempotent background job inside the caller's DB transaction."""
    scheduled = run_after or datetime.now(UTC)
    if idempotency_key:
        existing = (
            await db.execute(
                select(BackgroundJob).where(BackgroundJob.idempotency_key == idempotency_key)
            )
        ).scalar_one_or_none()
        if existing:
            return existing

        # Atomic upsert when running on PostgreSQL so concurrent callers stay idempotent.
        if db.bind and db.bind.dialect.name == "postgresql":
            stmt = (
                pg_insert(BackgroundJob)
                .values(
                    id=uuid7(),
                    organization_id=organization_id,
                    job_type=job_type,
                    idempotency_key=idempotency_key,
                    payload=payload or {},
                    status="queued",
                    attempts=0,
                    max_attempts=max_attempts,
                    run_after=scheduled,
                    created_at=datetime.now(UTC),
                )
                .on_conflict_do_nothing(index_elements=["idempotency_key"])
                .returning(BackgroundJob.id)
            )
            inserted_id = (await db.execute(stmt)).scalar_one_or_none()
            if inserted_id:
                return await db.get(BackgroundJob, inserted_id)
            return (
                await db.execute(
                    select(BackgroundJob).where(BackgroundJob.idempotency_key == idempotency_key)
                )
            ).scalar_one_or_none()

    job = BackgroundJob(
        organization_id=organization_id,
        job_type=job_type,
        idempotency_key=idempotency_key,
        payload=payload or {},
        status="queued",
        attempts=0,
        max_attempts=max_attempts,
        run_after=scheduled,
    )
    db.add(job)
    await db.flush()
    return job


async def claim_due_jobs(
    db: AsyncSession,
    *,
    limit: int = 10,
    stale_lock_minutes: int = DEFAULT_STALE_LOCK_MINUTES,
) -> list[BackgroundJob]:
    """Claim queued/retryable/stale jobs safely using FOR UPDATE SKIP LOCKED."""
    now = datetime.now(UTC)
    stale_cutoff = now - timedelta(minutes=stale_lock_minutes)

    stmt = (
        select(BackgroundJob)
        .where(
            BackgroundJob.attempts < BackgroundJob.max_attempts,
            BackgroundJob.run_after <= now,
            or_(
                BackgroundJob.status.in_(["queued", "retry"]),
                (BackgroundJob.status == "running") & (BackgroundJob.locked_at < stale_cutoff),
            ),
        )
        .order_by(BackgroundJob.run_after.asc())
        .limit(limit)
    )
    if db.bind and db.bind.dialect.name == "postgresql":
        stmt = stmt.with_for_update(skip_locked=True)

    jobs = (await db.execute(stmt)).scalars().all()
    for job in jobs:
        job.status = "running"
        job.locked_at = now
        job.attempts += 1
    await db.flush()
    return list(jobs)


def mark_job_succeeded(job: BackgroundJob) -> None:
    """Transition job to completed state."""
    job.status = "completed"
    job.completed_at = datetime.now(UTC)
    job.locked_at = None
    job.error_message = None


def mark_job_failed(job: BackgroundJob, error: str) -> None:
    """Retry with exponential backoff or move to failed/dead_letter."""
    now = datetime.now(UTC)
    job.error_message = error[:2000]
    job.locked_at = None
    if job.attempts >= job.max_attempts:
        job.status = "dead_letter"
    else:
        backoff_seconds = min(3600, 30 * (2 ** max(0, job.attempts - 1)))
        job.status = "retry"
        job.run_after = now + timedelta(seconds=backoff_seconds)
