from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.deps import TenantContext
from app.core.exceptions import NotFoundError
from app.modules.auth.models import User
from app.modules.notifications.email import enqueue_and_send_email
from app.modules.notifications.models import Notification, NotificationPreference
from app.modules.notifications.templates import render_email_html
from app.modules.outbox.models import EmailLog


async def notify_user(
    db: AsyncSession,
    *,
    organization_id: UUID,
    recipient_user_id: UUID,
    event_type: str,
    title: str,
    body: str,
    entity_type: str | None = None,
    entity_id: UUID | None = None,
    action_url: str | None = None,
    send_email: bool = True,
) -> Notification | None:
    """Create in-app notification and optionally email recipient per preferences."""
    pref = (
        await db.execute(
            select(NotificationPreference).where(
                NotificationPreference.organization_id == organization_id,
                NotificationPreference.user_id == recipient_user_id,
                NotificationPreference.event_type == event_type,
            )
        )
    ).scalar_one_or_none()

    in_app_enabled = pref.in_app_enabled if pref else True
    email_enabled = pref.email_enabled if pref else True

    notif: Notification | None = None
    if in_app_enabled:
        notif = Notification(
            organization_id=organization_id,
            recipient_user_id=recipient_user_id,
            event_type=event_type,
            title=title[:200],
            body=body,
            entity_type=entity_type,
            entity_id=entity_id,
            action_url=action_url,
        )
        db.add(notif)
        await db.flush()

    if send_email and email_enabled:
        user = await db.get(User, recipient_user_id)
        if user and user.is_active:
            full_url: str | None = None
            if action_url:
                if action_url.startswith(("http://", "https://")):
                    full_url = action_url
                else:
                    base = settings.frontend_url.rstrip("/")
                    path = action_url if action_url.startswith("/") else f"/{action_url}"
                    full_url = f"{base}{path}"
            elif entity_type == "contract" and entity_id:
                full_url = f"{settings.frontend_url.rstrip('/')}/contracts/{entity_id}"

            cta_label = (
                "Open Contract in Clausen"
                if full_url and "/contracts/" in full_url
                else "Open in Clausen"
            )
            eyebrow_map = {
                "approval_requested": "Review & Approval",
                "approval_reminder": "Action Reminder",
                "approval_approved": "Approved",
                "approval_rejected": "Action Required",
                "approval_revision_requested": "Changes Requested",
                "signature_requested": "E-Signature",
            }
            badge_tone = (
                "danger"
                if "reject" in event_type or "declin" in event_type
                else "warning"
                if "reminder" in event_type or "revision" in event_type
                else "success"
                if "approv" in event_type and "request" not in event_type
                else "info"
            )
            await enqueue_and_send_email(
                db,
                recipient_email=user.email,
                subject=title,
                template_key=event_type,
                html_body=render_email_html(
                    title=title,
                    eyebrow=eyebrow_map.get(event_type, "Notification"),
                    badge_label=event_type.replace("_", " ").title(),
                    badge_tone=badge_tone,
                    greeting=f"Hello {user.full_name or user.email},",
                    intro=body,
                    cta_label=cta_label if full_url else None,
                    cta_url=full_url,
                ),
                text_body=(
                    f"Hello {user.full_name or user.email},\n\n"
                    f"{title}\n\n{body}\n"
                    + (f"\nOpen in Clausen: {full_url}\n" if full_url else "")
                ),
                organization_id=organization_id,
                aggregate_type=entity_type or "notification",
                aggregate_id=entity_id,
            )

    return notif


async def list_notifications(db: AsyncSession, *, ctx: TenantContext, limit: int = 50) -> dict:
    rows = (
        (
            await db.execute(
                select(Notification)
                .where(
                    Notification.organization_id == ctx.organization_id,
                    Notification.recipient_user_id == ctx.user_id,
                )
                .order_by(Notification.created_at.desc())
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )
    unread = (
        await db.execute(
            select(func.count()).where(
                Notification.organization_id == ctx.organization_id,
                Notification.recipient_user_id == ctx.user_id,
                Notification.is_read.is_(False),
            )
        )
    ).scalar_one()
    return {
        "items": [
            {
                "id": str(n.id),
                "event_type": n.event_type,
                "title": n.title,
                "body": n.body,
                "entity_type": n.entity_type,
                "entity_id": str(n.entity_id) if n.entity_id else None,
                "action_url": n.action_url,
                "is_read": n.is_read,
                "created_at": n.created_at.isoformat(),
            }
            for n in rows
        ],
        "unread_count": int(unread),
    }


async def mark_read(db: AsyncSession, *, ctx: TenantContext, notification_id: UUID) -> dict:
    n = (
        await db.execute(
            select(Notification).where(
                Notification.id == notification_id,
                Notification.organization_id == ctx.organization_id,
                Notification.recipient_user_id == ctx.user_id,
            )
        )
    ).scalar_one_or_none()
    if not n:
        raise NotFoundError("Notification not found.")
    n.is_read = True
    n.read_at = datetime.now(UTC)
    await db.commit()
    return {"id": str(n.id), "is_read": True}


async def mark_all_read(db: AsyncSession, *, ctx: TenantContext) -> dict:
    await db.execute(
        update(Notification)
        .where(
            Notification.organization_id == ctx.organization_id,
            Notification.recipient_user_id == ctx.user_id,
            Notification.is_read.is_(False),
        )
        .values(is_read=True, read_at=datetime.now(UTC))
    )
    await db.commit()
    return {"status": "ok"}


async def list_preferences(db: AsyncSession, *, ctx: TenantContext) -> list[dict]:
    rows = (
        (
            await db.execute(
                select(NotificationPreference).where(
                    NotificationPreference.organization_id == ctx.organization_id,
                    NotificationPreference.user_id == ctx.user_id,
                )
            )
        )
        .scalars()
        .all()
    )
    return [
        {
            "event_type": p.event_type,
            "in_app_enabled": p.in_app_enabled,
            "email_enabled": p.email_enabled,
        }
        for p in rows
    ]


async def update_preferences(
    db: AsyncSession, *, ctx: TenantContext, items: list[dict]
) -> list[dict]:
    for item in items:
        evt = str(item["event_type"])
        pref = (
            await db.execute(
                select(NotificationPreference).where(
                    NotificationPreference.organization_id == ctx.organization_id,
                    NotificationPreference.user_id == ctx.user_id,
                    NotificationPreference.event_type == evt,
                )
            )
        ).scalar_one_or_none()
        if not pref:
            pref = NotificationPreference(
                organization_id=ctx.organization_id,
                user_id=ctx.user_id,
                event_type=evt,
            )
            db.add(pref)
        pref.in_app_enabled = bool(item.get("in_app_enabled", True))
        pref.email_enabled = bool(item.get("email_enabled", True))
    await db.commit()
    return await list_preferences(db, ctx=ctx)


async def list_delivery_logs(db: AsyncSession, *, ctx: TenantContext) -> list[dict]:
    rows = (
        (
            await db.execute(
                select(EmailLog)
                .where(EmailLog.organization_id == ctx.organization_id)
                .order_by(EmailLog.created_at.desc())
                .limit(100)
            )
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": str(e.id),
            "provider_code": e.provider_code,
            "recipient_email": e.recipient_email,
            "subject": e.subject,
            "template_key": e.template_key,
            "status": e.status,
            "error_message": e.error_message,
            "sent_at": e.sent_at.isoformat() if e.sent_at else None,
            "created_at": e.created_at.isoformat(),
        }
        for e in rows
    ]
