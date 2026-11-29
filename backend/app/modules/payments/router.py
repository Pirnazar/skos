"""Payment provider webhooks + development-only mock payment controls."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import NotFoundError
from app.core.rate_limit import RateLimit, client_ip
from app.db.session import get_session
from app.integrations.payments import get_payment_provider
from app.integrations.payments.base import WebhookRequest
from app.integrations.payments.mock import MockProvider, sign
from app.modules.payments import service

webhook_router = APIRouter(prefix="/webhooks", tags=["webhooks"])
dev_router = APIRouter(prefix="/dev", tags=["dev (development only)"])


@webhook_router.post(
    "/payments/{provider}",
    summary="Уведомления платёжного провайдера",
    description=(
        "Аутентификация по документации провайдера (ЮKassa: IP allowlist + повторный запрос статуса через API; "
        "Т-Банк: Token SHA-256). Повторные события подтверждаются, но не обрабатываются повторно."
    ),
)
async def payment_webhook(
    provider: str,
    request: Request,
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("webhook", 600, 60)),
) -> Response:
    if provider not in ("yookassa", "tbank", "mock"):
        raise NotFoundError("Провайдер не найден")
    body = await request.body()
    headers = {k.lower(): v for k, v in request.headers.items()}
    await service.handle_webhook(
        session, provider, WebhookRequest(headers=headers, body=body, client_ip=client_ip(request))
    )
    content, media_type = get_payment_provider(provider).webhook_ack()
    return Response(content=content, media_type=media_type)


@dev_router.post(
    "/mock-payments/{provider_payment_id}/{outcome}",
    summary="DEV: имитировать результат mock-оплаты (подписанный webhook)",
)
async def simulate_mock_payment(
    provider_payment_id: str,
    outcome: Literal["succeeded", "cancelled"],
    session: AsyncSession = Depends(get_session),
) -> dict:
    settings = get_settings()
    if not (settings.payment_mock_enabled and settings.app_env in ("development", "test")):
        raise NotFoundError()
    body = MockProvider.simulate(provider_payment_id, outcome)
    result = await service.handle_webhook(
        session, "mock", WebhookRequest(headers={"x-mock-signature": sign(body)}, body=body, client_ip="127.0.0.1")
    )
    return {"result": result}
