import secrets
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, Header
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db, set_tenant_context
from app.core.exceptions import AuthenticationError
from app.modules.notifications.email import dispatch_email_now
from app.modules.notifications.service import notify_user
from app.modules.organizations.models import Organization
from app.modules.outbox.jobs import claim_due_jobs, mark_job_failed, mark_job_succeeded
from app.modules.outbox.models import OutboxEvent
from app.modules.renewals.router import run_renewal_sweep_for_org
from app.modules.workflows.models import ApprovalRequest

router = APIRouter(prefix="/internal", tags=["Internal Workers & Drain"])


async def _execute_background_job(db: AsyncSession, job) -> None:
    """Dispatch persistent PostgreSQL-backed background jobs by type."""
    payload = job.payload or {}
    if job.job_type == "email.send":
        _, _, err = await dispatch_email_now(
            recipient=payload.get("recipient_email", ""),
            subject=payload.get("subject", "Clausen Notification"),
            html_body=payload.get("html_body", ""),
            text_body=payload.get("text_body", ""),
        )
        if err is not None:
            raise RuntimeError(err)
    elif job.job_type == "renewals.sweep" and job.organization_id:
        await set_tenant_context(db, job.organization_id)
        await run_renewal_sweep_for_org(db, organization_id=job.organization_id)
    else:
        raise ValueError(f"Unsupported background job type: {job.job_type}")


async def run_drain_cycle(db: AsyncSession) -> dict[str, int]:
    """Drain PostgreSQL background jobs, outbox emails, SLA escalations, and renewal sweeps."""
    now = datetime.now(UTC)

    # 1. Process durable PostgreSQL background_jobs rows (idempotent, retryable)
    claimed_jobs = await claim_due_jobs(db, limit=20)
    jobs_completed = 0
    jobs_failed = 0
    for job in claimed_jobs:
        try:
            await _execute_background_job(db, job)
            mark_job_succeeded(job)
            jobs_completed += 1
        except Exception as exc:
            mark_job_failed(job, str(exc))
            jobs_failed += 1

    # 2. Retry pending/failed email outbox events with row-level lock to prevent duplicate sends
    pending_events = (
        (
            await db.execute(
                select(OutboxEvent)
                .where(
                    OutboxEvent.status.in_(["pending", "failed"]),
                    OutboxEvent.next_attempt_at <= now,
                    OutboxEvent.retry_count < 3,
                )
                .with_for_update(skip_locked=True)
                .limit(25)
            )
        )
        .scalars()
        .all()
    )

    outbox_processed = 0
    for evt in pending_events:
        if evt.event_type.startswith("email."):
            p = evt.payload or {}
            _, _, err = await dispatch_email_now(
                recipient=p.get("recipient_email", ""),
                subject=p.get("subject", "Clausen Notification"),
                html_body=p.get("html_body", ""),
                text_body=p.get("text_body", ""),
            )
            if err is None:
                evt.status = "processed"
                evt.processed_at = now
                outbox_processed += 1
            else:
                evt.retry_count += 1
                evt.last_error = str(err)[:500]
                if evt.retry_count >= 3:
                    evt.status = "dead_letter"
                else:
                    # Exponential backoff: 2m, 4m
                    evt.next_attempt_at = now + timedelta(minutes=2**evt.retry_count)

    # 3. Per-organization renewal sweeps and approval SLA escalations
    org_ids = (
        (await db.execute(select(Organization.id).where(Organization.status == "active")))
        .scalars()
        .all()
    )

    renewals_notified = 0
    escalations_sent = 0
    for org_id in org_ids:
        await set_tenant_context(db, org_id)
        renewals_notified += await run_renewal_sweep_for_org(db, organization_id=org_id)

        overdue = (
            (
                await db.execute(
                    select(ApprovalRequest).where(
                        ApprovalRequest.organization_id == org_id,
                        ApprovalRequest.status == "pending",
                        ApprovalRequest.due_at.is_not(None),
                        ApprovalRequest.due_at < now,
                        ApprovalRequest.escalated_at.is_(None),
                    )
                )
            )
            .scalars()
            .all()
        )
        for req in overdue:
            if req.escalate_to_user_id:
                await notify_user(
                    db,
                    organization_id=org_id,
                    recipient_user_id=req.escalate_to_user_id,
                    event_type="approval_escalated",
                    title=f"Approval SLA Breached: {req.title}",
                    body="An approval request has passed its SLA deadline and requires attention.",
                    entity_type="contract",
                    entity_id=req.contract_id,
                )
                escalations_sent += 1
            req.escalated_at = now

    # Always reset tenant context after sweeping organizations so pooled connections stay clean
    await db.execute(text("SELECT set_config('app.current_organization_id', '', true)"))
    await db.commit()
    return {
        "jobs_completed": jobs_completed,
        "jobs_failed": jobs_failed,
        "outbox_processed": outbox_processed,
        "renewals_notified": renewals_notified,
        "escalations_sent": escalations_sent,
    }


@router.post("/jobs/drain")
async def drain_jobs(
    x_internal_cron_secret: str | None = Header(default=None, alias="X-Internal-Cron-Secret"),
    db: AsyncSession = Depends(get_db),
) -> dict[str, int]:
    """Authenticated endpoint for external schedulers (no Redis required)."""
    if not x_internal_cron_secret or not secrets.compare_digest(
        x_internal_cron_secret, settings.internal_cron_secret
    ):
        raise AuthenticationError("Invalid internal cron secret.", code="INVALID_CRON_SECRET")
    return await run_drain_cycle(db)
