from __future__ import annotations

from app.core.errors import IntegrationNotConfigured
from app.integrations.payments.base import PaymentProvider
from app.integrations.payments.mock import MockProvider
from app.integrations.payments.tbank import TBankProvider
from app.integrations.payments.yookassa import YooKassaProvider

ONLINE_PROVIDERS: dict[str, PaymentProvider] = {
    "mock": MockProvider(),
    "yookassa": YooKassaProvider(),
    "tbank": TBankProvider(),
}

OFFLINE_PROVIDER = "offline"


def get_payment_provider(code: str) -> PaymentProvider:
    provider = ONLINE_PROVIDERS.get(code)
    if provider is None:
        raise IntegrationNotConfigured(f"Платёжный провайдер «{code}» неизвестен", code="payment_provider_unknown")
    return provider


def provider_ready(code: str) -> bool:
    if code == OFFLINE_PROVIDER:
        return True
    provider = ONLINE_PROVIDERS.get(code)
    return bool(provider and provider.is_configured())
