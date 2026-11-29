"""E-mail delivery backends: SMTP (production / Mailpit locally), console (dev), disabled."""

from __future__ import annotations

import asyncio
import logging
import smtplib
from email.message import EmailMessage
from typing import Protocol

from app.core.config import get_settings

logger = logging.getLogger("skos.email")


class EmailSender(Protocol):
    async def send(self, to: str, subject: str, body: str) -> bool: ...


class SmtpSender:
    async def send(self, to: str, subject: str, body: str) -> bool:
        settings = get_settings()
        message = EmailMessage()
        message["From"] = settings.email_from
        message["To"] = to
        message["Subject"] = subject
        message.set_content(body)

        def _send() -> None:
            with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as smtp:
                if settings.smtp_use_tls:
                    smtp.starttls()
                if settings.smtp_username:
                    smtp.login(settings.smtp_username, settings.smtp_password)
                smtp.send_message(message)

        await asyncio.to_thread(_send)
        return True


class ConsoleSender:
    async def send(self, to: str, subject: str, body: str) -> bool:
        # The logger masks e-mail addresses; body may contain one-time links — dev only.
        logger.info("email_console", extra={"to": to, "subject": subject, "body_preview": body[:500]})
        return True


class DisabledSender:
    async def send(self, to: str, subject: str, body: str) -> bool:
        return False


def get_email_sender() -> EmailSender:
    backend = get_settings().email_backend
    if backend == "smtp":
        return SmtpSender()
    if backend == "console":
        return ConsoleSender()
    return DisabledSender()
