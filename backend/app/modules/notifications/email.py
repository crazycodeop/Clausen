import asyncio
import smtplib
from datetime import UTC, datetime
from email.message import EmailMessage
from uuid import UUID

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.middleware import logger
from app.modules.notifications.templates import ensure_branded_html
from app.modules.outbox.models import EmailLog, OutboxEvent


def _send_via_smtp(recipient: str, subject: str, html_body: str, text_body: str) -> str:
    msg = EmailMessage()
    msg["From"] = f"{settings.email_from_name} <{settings.email_from_address}>"
    msg["To"] = recipient
    msg["Subject"] = subject
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype="html")

    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=5) as smtp:
        if settings.smtp_use_tls:
            smtp.starttls()
        if settings.smtp_username and settings.smtp_password:
            smtp.login(settings.smtp_username, settings.smtp_password)
        smtp.send_message(msg)
    return f"smtp-{int(datetime.now(UTC).timestamp())}"


async def _send_via_resend(recipient: str, subject: str, html_body: str, text_body: str) -> str:
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.post(
            "https://api.resend.com/emails",
            headers={"Authorization": f"Bearer {settings.resend_api_key}"},
            json={
                "from": f"{settings.email_from_name} <{settings.email_from_address}>",
                "to": [recipient],
                "subject": subject,
                "html": html_body,
                "text": text_body,
            },
        )
        resp.raise_for_status()
        data = resp.json()
        return data.get("id", "resend-sent")


async def _send_via_brevo(recipient: str, subject: str, html_body: str, text_body: str) -> str:
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.post(
            "https://api.brevo.com/v3/smtp/email",
            headers={"api-key": settings.brevo_api_key or ""},
            json={
                "sender": {"name": settings.email_from_name, "email": settings.email_from_address},
                "to": [{"email": recipient}],
                "subject": subject,
                "htmlContent": html_body,
                "textContent": text_body,
            },
        )
        resp.raise_for_status()
        data = resp.json()
        return data.get("messageId", "brevo-sent")


async def dispatch_email_now(
    *,
    recipient: str,
    subject: str,
    html_body: str,
    text_body: str,
) -> tuple[str, str | None, str | None]:
    """Deliver email via configured provider with Resend->Brevo->SMTP fallback."""
    provider = settings.email_provider
    try:
        if provider == "resend" and settings.resend_api_key:
            try:
                msg_id = await _send_via_resend(recipient, subject, html_body, text_body)
                return "resend", msg_id, None
            except Exception as resend_err:
                if settings.brevo_api_key:
                    msg_id = await _send_via_brevo(recipient, subject, html_body, text_body)
                    return "brevo", msg_id, None
                raise resend_err
        if provider == "brevo" and settings.brevo_api_key:
            msg_id = await _send_via_brevo(recipient, subject, html_body, text_body)
            return "brevo", msg_id, None

        msg_id = await asyncio.to_thread(_send_via_smtp, recipient, subject, html_body, text_body)
        return "smtp", msg_id, None
    except Exception as exc:
        logger.warning("email_dispatch_failed", provider=provider, error=str(exc))
        return provider, None, str(exc)


async def enqueue_and_send_email(
    db: AsyncSession,
    *,
    recipient_email: str,
    subject: str,
    template_key: str,
    html_body: str,
    text_body: str,
    organization_id: UUID | None = None,
    aggregate_type: str = "email",
    aggregate_id: UUID | None = None,
) -> EmailLog:
    """Record a transactional outbox event, deliver email, and log result."""
    branded_html = ensure_branded_html(html_body, subject=subject, template_key=template_key)
    outbox = OutboxEvent(
        organization_id=organization_id,
        event_type=f"email.{template_key}",
        aggregate_type=aggregate_type,
        aggregate_id=aggregate_id,
        payload={
            "recipient_email": recipient_email,
            "subject": subject,
            "template_key": template_key,
            "html_body": branded_html,
            "text_body": text_body,
        },
        status="pending",
    )
    db.add(outbox)
    await db.flush()

    provider_used, provider_msg_id, err = await dispatch_email_now(
        recipient=recipient_email,
        subject=subject,
        html_body=branded_html,
        text_body=text_body,
    )

    now = datetime.now(UTC)
    if err is None:
        outbox.status = "processed"
        outbox.processed_at = now
        log_status = "sent"
    else:
        outbox.status = "failed"
        outbox.last_error = err
        log_status = "failed"

    email_log = EmailLog(
        organization_id=organization_id,
        outbox_event_id=outbox.id,
        provider_code=provider_used,
        recipient_email=recipient_email,
        subject=subject,
        template_key=template_key,
        provider_message_id=provider_msg_id,
        status=log_status,
        error_message=err,
        sent_at=now if err is None else None,
    )
    db.add(email_log)
    await db.flush()
    return email_log
