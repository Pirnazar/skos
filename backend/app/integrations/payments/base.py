"""Payment provider interface (acquiring). Business code depends only on this module."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Protocol


@dataclass
class ReceiptItem:
    name: str
    quantity: int
    unit_price: int  # minor units, after discount
    vat_code: str  # app.modules.catalog.models.VatCode
    payment_mode: str = "full_prepayment"  # full_prepayment | full_payment
    payment_subject: str = "commodity"
    marking_codes: list[str] = field(default_factory=list)


@dataclass
class Receipt:
    customer_email: str | None
    customer_phone: str | None
    items: list[ReceiptItem]
    currency: str


@dataclass
class CreatePayment:
    order_id: str
    order_number: str
    amount: int
    currency: str
    description: str
    return_url: str
    idempotency_key: str
    receipt: Receipt | None = None


@dataclass
class ProviderPayment:
    provider_payment_id: str
    status: str  # app.modules.payments.models.TransactionStatus values
    amount: int
    currency: str
    confirmation_url: str | None = None
    order_id: str | None = None  # from provider metadata — must match our order
    raw: dict = field(default_factory=dict)


@dataclass
class ProviderRefund:
    provider_refund_id: str | None
    status: str  # pending | succeeded | failed
    amount: int
    raw: dict = field(default_factory=dict)


@dataclass
class WebhookEvent:
    dedupe_key: str
    event_type: str
    provider_payment_id: str | None
    payload: dict


@dataclass
class WebhookRequest:
    headers: dict[str, str]
    body: bytes
    client_ip: str | None


class PaymentProvider(Protocol):
    code: str
    # ready | dev_only | not_configured | requires_sandbox_verification
    status: str
    supports_receipts: bool

    def is_configured(self) -> bool: ...

    async def create_payment(self, request: CreatePayment) -> ProviderPayment: ...

    async def get_payment(self, provider_payment_id: str) -> ProviderPayment: ...

    async def cancel_payment(self, provider_payment_id: str, idempotency_key: str) -> ProviderPayment: ...

    async def create_refund(
        self, provider_payment_id: str, amount: int, currency: str, idempotency_key: str, receipt: Receipt | None
    ) -> ProviderRefund: ...

    def authenticate_webhook(self, request: WebhookRequest) -> WebhookEvent:
        """Verifies the notification per provider documentation; raises UnauthorizedError otherwise."""
        ...

    def webhook_ack(self) -> tuple[str, str]:
        """(body, media_type) the provider expects as a successful acknowledgement."""
        ...


def to_decimal_string(amount: int) -> str:
    """Minor units → "1234.50" (string, never float)."""
    sign = "-" if amount < 0 else ""
    amount = abs(amount)
    return f"{sign}{amount // 100}.{amount % 100:02d}"


def from_decimal_string(value: str) -> int:
    whole, _, frac = str(value).partition(".")
    frac = (frac + "00")[:2]
    sign = -1 if whole.startswith("-") else 1
    return sign * (abs(int(whole or "0")) * 100 + int(frac))
