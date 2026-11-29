"""Т-Банк (Tinkoff) Internet Acquiring adapter (API v2: https://www.tbank.ru/kassa/dev/payments/).

Status: ``requires_sandbox_verification`` — implemented against the public documentation; verify on the
test terminal before production.

Authentication of requests and notifications uses the documented ``Token``: SHA-256 over the values of all
root-level scalar parameters plus ``Password``, ordered by parameter name.
"""

from __future__ import annotations

import hashlib
import hmac
import json

import httpx

from app.core.config import get_settings
from app.core.errors import IntegrationError, IntegrationNotConfigured, UnauthorizedError
from app.integrations.payments.base import (
    CreatePayment,
    ProviderPayment,
    ProviderRefund,
    Receipt,
    WebhookEvent,
    WebhookRequest,
)

API_URL = "https://securepay.tinkoff.ru/v2"
STATUS_MAP = {
    "CONFIRMED": "succeeded",
    "AUTHORIZED": "waiting_for_capture",
    "REJECTED": "failed",
    "DEADLINE_EXPIRED": "failed",
    "AUTH_FAIL": "failed",
    "CANCELED": "cancelled",
    "REVERSED": "cancelled",
    "PARTIAL_REFUNDED": "succeeded",
    "REFUNDED": "succeeded",
}
TAX_CODES = {"none": "none", "vat0": "vat0", "vat5": "vat5", "vat7": "vat7", "vat10": "vat10", "vat20": "vat20"}


def make_token(params: dict, password: str) -> str:
    values: dict[str, str] = {}
    for key, value in params.items():
        if key == "Token" or isinstance(value, dict | list):
            continue
        values[key] = ("true" if value else "false") if isinstance(value, bool) else str(value)
    values["Password"] = password
    concatenated = "".join(values[k] for k in sorted(values))
    return hashlib.sha256(concatenated.encode()).hexdigest()


def receipt_payload(receipt: Receipt) -> dict:
    data: dict = {"Taxation": "osn", "Items": []}  # Taxation must match the seller's regime (MerchantLegalProfile)
    if receipt.customer_email:
        data["Email"] = receipt.customer_email
    if receipt.customer_phone:
        data["Phone"] = receipt.customer_phone
    for item in receipt.items:
        data["Items"].append(
            {
                "Name": item.name[:128],
                "Price": item.unit_price,
                "Quantity": item.quantity,
                "Amount": item.unit_price * item.quantity,
                "Tax": TAX_CODES.get(item.vat_code, "none"),
                "PaymentMethod": item.payment_mode,
                "PaymentObject": item.payment_subject,
            }
        )
    return data


class TBankProvider:
    code = "tbank"
    status = "requires_sandbox_verification"
    supports_receipts = True

    def is_configured(self) -> bool:
        s = get_settings()
        return bool(s.tbank_terminal_key and s.tbank_password)

    async def _call(self, method: str, params: dict) -> dict:
        if not self.is_configured():
            raise IntegrationNotConfigured("Т-Банк Эквайринг не подключён", code="payment_provider_not_configured")
        s = get_settings()
        body = {"TerminalKey": s.tbank_terminal_key, **params}
        body["Token"] = make_token(body, s.tbank_password)
        try:
            async with httpx.AsyncClient(base_url=API_URL, timeout=httpx.Timeout(15.0)) as client:
                response = await client.post(f"/{method}", json=body)
        except httpx.HTTPError as exc:
            raise IntegrationError("Т-Банк недоступен", code="payment_provider_unavailable") from exc
        data = response.json() if response.content else {}
        if response.status_code >= 400 or not data.get("Success", False):
            raise IntegrationError(
                "Ошибка Т-Банк", code="payment_provider_error", details={"errorCode": data.get("ErrorCode")}
            )
        return data

    def _to_payment(self, data: dict, fallback_amount: int = 0, currency: str = "RUB") -> ProviderPayment:
        return ProviderPayment(
            provider_payment_id=str(data.get("PaymentId")),
            status=STATUS_MAP.get(str(data.get("Status", "")), "pending"),
            amount=int(data.get("Amount", fallback_amount) or fallback_amount),
            currency=currency,
            confirmation_url=data.get("PaymentURL"),
            order_id=data.get("OrderId"),
            raw=data,
        )

    async def create_payment(self, request: CreatePayment) -> ProviderPayment:
        params: dict = {
            "Amount": request.amount,
            "OrderId": request.order_id,
            "Description": request.description[:140],
            "SuccessURL": request.return_url,
        }
        if request.receipt is not None:
            params["Receipt"] = receipt_payload(request.receipt)
        data = await self._call("Init", params)
        return self._to_payment(data, request.amount, request.currency)

    async def get_payment(self, provider_payment_id: str) -> ProviderPayment:
        return self._to_payment(await self._call("GetState", {"PaymentId": provider_payment_id}))

    async def cancel_payment(self, provider_payment_id: str, idempotency_key: str) -> ProviderPayment:
        return self._to_payment(await self._call("Cancel", {"PaymentId": provider_payment_id}))

    async def create_refund(
        self, provider_payment_id: str, amount: int, currency: str, idempotency_key: str, receipt: Receipt | None
    ) -> ProviderRefund:
        params: dict = {"PaymentId": provider_payment_id, "Amount": amount}
        if receipt is not None:
            params["Receipt"] = receipt_payload(receipt)
        data = await self._call("Cancel", params)
        status = "succeeded" if data.get("Status") in ("REFUNDED", "PARTIAL_REFUNDED", "REVERSED") else "pending"
        return ProviderRefund(str(data.get("PaymentId")), status, amount, data)

    def authenticate_webhook(self, request: WebhookRequest) -> WebhookEvent:
        if not self.is_configured():
            raise IntegrationNotConfigured("Т-Банк Эквайринг не подключён", code="payment_provider_not_configured")
        try:
            payload = json.loads(request.body)
        except ValueError as exc:
            raise UnauthorizedError("Malformed notification", code="invalid_webhook") from exc
        s = get_settings()
        expected = make_token(payload, s.tbank_password)
        if (
            not hmac.compare_digest(str(payload.get("Token", "")), expected)
            or payload.get("TerminalKey") != s.tbank_terminal_key
        ):
            raise UnauthorizedError("Invalid notification token", code="invalid_webhook_signature")
        return WebhookEvent(
            dedupe_key=f"{payload.get('PaymentId')}:{payload.get('Status')}:{payload.get('Amount')}",
            event_type=str(payload.get("Status")),
            provider_payment_id=str(payload.get("PaymentId")),
            payload=payload,
        )

    def webhook_ack(self) -> tuple[str, str]:
        return "OK", "text/plain"
