"""Notification outbox: ``enqueue`` writes a row inside the caller's transaction; the worker delivers it.
A failed SMTP call therefore never breaks checkout, and nothing is sent for rolled-back transactions."""

from __future__ import annotations

import logging
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.integrations.email import get_email_sender
from app.modules.notifications.models import Notification, NotificationStatus
from app.modules.notifications.templates import render

logger = logging.getLogger("skos.notifications")
MAX_ATTEMPTS = 5


def enqueue_email(
    session: AsyncSession,
    *,
    to: str,
    template: str,
    locale: str = "ru",
    params: dict | None = None,
    order_id: uuid.UUID | None = None,
    user_id: uuid.UUID | None = None,
) -> Notification | None:
    if not to:
        return None
    subject, body = render(template, locale, params or {})
    notification = Notification(
        channel="email",
        template=template,
        recipient=to,
        subject=subject,
        body=body,
        payload={"locale": locale},
        order_id=order_id,
        user_id=user_id,
    )
    session.add(notification)
    return notification


async def dispatch_pending(session: AsyncSession, batch_size: int = 50) -> int:
    """Delivers due notifications. Uses SKIP LOCKED so several workers can run concurrently."""
    now = datetime.now(UTC)
    rows = (
        await session.scalars(
            select(Notification)
            .where(Notification.status == NotificationStatus.pending, Notification.scheduled_at <= now)
            .order_by(Notification.scheduled_at)
            .limit(batch_size)
            .with_for_update(skip_locked=True)
        )
    ).all()
    sender = get_email_sender()
    sent = 0
    for notification in rows:
        notification.attempts += 1
        try:
            if notification.channel != "email":
                notification.status = NotificationStatus.skipped
                notification.last_error = "channel_not_configured"
                continue
            delivered = await sender.send(notification.recipient, notification.subject, notification.body)
            if delivered:
                notification.status = NotificationStatus.sent
                notification.sent_at = now
                sent += 1
            else:
                notification.status = NotificationStatus.skipped
                notification.last_error = "email_backend_disabled"
        except Exception as exc:  # delivery errors are retried with backoff
            logger.warning("notification_failed", extra={"notification_id": str(notification.id)})
            notification.last_error = str(exc)[:500]
            if notification.attempts >= MAX_ATTEMPTS:
                notification.status = NotificationStatus.failed
            else:
                notification.scheduled_at = now + timedelta(minutes=2**notification.attempts)
    await session.commit()
    return sent
