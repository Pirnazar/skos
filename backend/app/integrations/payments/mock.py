"""Mock acquiring for local development and automated tests ONLY.

* Refuses to work unless PAYMENT_MOCK_ENABLED=true, which settings forbid in staging/production.
* Payments start as ``pending``; success happens only through a signed mock webhook (dev endpoint or tests),
  exactly like a real provider — never from a frontend redirect.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import uuid

from app.core.config import get_settings
from app.core.errors import IntegrationNotConfigured, NotFoundError, UnauthorizedError
from app.integrations.payments.base import (
    CreatePayment,
    ProviderPayment,
    ProviderRefund,
    Receipt,
    WebhookEvent,
    WebhookRequest,
)

_STATE: dict[str, ProviderPayment] = {}


def sign(body: bytes) -> str:
    return hmac.new(get_settings().secret_key.encode(), body, hashlib.sha256).hexdigest()


class MockProvider:
    code = "mock"
    status = "dev_only"
    supports_receipts = True

    def is_configured(self) -> bool:
        settings = get_settings()
        return settings.payment_mock_enabled and settings.app_env in ("development", "test")

    def _guard(self) -> None:
        if not self.is_configured():
            raise IntegrationNotConfigured("Mock-оплата отключена", code="payment_provider_not_configured")

    async def create_payment(self, request: CreatePayment) -> ProviderPayment:
        self._guard()
        payment_id = f"mock_{uuid.uuid4().hex}"
        base = get_settings().public_site_url.rstrip("/")
        payment = ProviderPayment(
            provider_payment_id=payment_id,
            status="pending",
            amount=request.amount,
            currency=request.currency,
            confirmation_url=f"{base}/dev/mock-payment?paymentId={payment_id}",
            order_id=request.order_id,
            raw={"mock": True, "idempotencyKey": request.idempotency_key},
        )
        _STATE[payment_id] = payment
        return payment

    async def get_payment(self, provider_payment_id: str) -> ProviderPayment:
        self._guard()
        payment = _STATE.get(provider_payment_id)
        if payment is None:
            raise NotFoundError("Mock payment not found")
        return payment

    async def cancel_payment(self, provider_payment_id: str, idempotency_key: str) -> ProviderPayment:
        payment = await self.get_payment(provider_payment_id)
        if payment.status in ("pending", "waiting_for_capture"):
            payment.status = "cancelled"
        return payment

    async def create_refund(
        self, provider_payment_id: str, amount: int, currency: str, idempotency_key: str, receipt: Receipt | None
    ) -> ProviderRefund:
        await self.get_payment(provider_payment_id)
        return ProviderRefund(f"mock_refund_{uuid.uuid4().hex}", "succeeded", amount, {"mock": True})

    def authenticate_webhook(self, request: WebhookRequest) -> WebhookEvent:
        self._guard()
        signature = request.headers.get("x-mock-signature", "")
        if not hmac.compare_digest(signature, sign(request.body)):
            raise UnauthorizedError("Invalid webhook signature", code="invalid_webhook_signature")
        payload = json.loads(request.body)
        return WebhookEvent(
            dedupe_key=str(payload["eventId"]),
            event_type=str(payload["event"]),
            provider_payment_id=str(payload["paymentId"]),
            payload=payload,
        )

    def webhook_ack(self) -> tuple[str, str]:
        return '{"ok":true}', "application/json"

    # ── test/dev helpers ──
    @staticmethod
    def simulate(provider_payment_id: str, status: str, *, amount: int | None = None) -> bytes:
        """Changes provider-side state and returns a signed webhook body."""
        payment = _STATE.get(provider_payment_id)
        if payment is None:
            raise NotFoundError("Mock payment not found")
        payment.status = status
        if amount is not None:
            payment.amount = amount
        return json.dumps(
            {"eventId": uuid.uuid4().hex, "event": f"payment.{status}", "paymentId": provider_payment_id}
        ).encode()
