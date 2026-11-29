"""ЮKassa adapter (API v3: https://yookassa.ru/developers/api).

Status: ``requires_sandbox_verification`` — implemented against the public documentation, but it must be
verified with a test shop (and the contract signed) before production use.

Webhook authentication: ЮKassa notifications are not signed. Per the documentation the notification is
(1) accepted only from ЮKassa IP ranges (YOOKASSA_WEBHOOK_IP_ALLOWLIST) and (2) never trusted as-is —
the payment object is re-fetched from the API and only that authoritative state is applied.
"""

from __future__ import annotations

import ipaddress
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
    from_decimal_string,
    to_decimal_string,
)

API_URL = "https://api.yookassa.ru/v3"
STATUS_MAP = {
    "pending": "pending",
    "waiting_for_capture": "waiting_for_capture",
    "succeeded": "succeeded",
    "canceled": "cancelled",
}
# ЮKassa vat_code values — verify against the current documentation for the seller's tax regime.
VAT_CODES = {"none": 1, "vat0": 2, "vat10": 3, "vat20": 4, "vat5": 7, "vat7": 8}


def receipt_payload(receipt: Receipt) -> dict:
    customer: dict[str, str] = {}
    if receipt.customer_email:
        customer["email"] = receipt.customer_email
    elif receipt.customer_phone:
        customer["phone"] = receipt.customer_phone.lstrip("+")
    items = []
    for item in receipt.items:
        entry = {
            "description": item.name[:128],
            "quantity": f"{item.quantity}.00",
            "amount": {"value": to_decimal_string(item.unit_price), "currency": receipt.currency},
            "vat_code": VAT_CODES.get(item.vat_code, 1),
            "payment_mode": item.payment_mode,
            "payment_subject": item.payment_subject,
        }
        items.append(entry)
    return {"customer": customer, "items": items}


class YooKassaProvider:
    code = "yookassa"
    status = "requires_sandbox_verification"
    supports_receipts = True

    def is_configured(self) -> bool:
        s = get_settings()
        return bool(s.yookassa_shop_id and s.yookassa_secret_key)

    def _client(self) -> httpx.AsyncClient:
        if not self.is_configured():
            raise IntegrationNotConfigured("ЮKassa не подключена", code="payment_provider_not_configured")
        s = get_settings()
        return httpx.AsyncClient(
            base_url=API_URL, auth=(s.yookassa_shop_id, s.yookassa_secret_key), timeout=httpx.Timeout(15.0)
        )

    async def _request(self, method: str, path: str, *, idempotency_key: str | None = None, json_body=None) -> dict:  # type: ignore[no-untyped-def]
        headers = {"Idempotence-Key": idempotency_key} if idempotency_key else {}
        async with self._client() as client:
            try:
                response = await client.request(method, path, json=json_body, headers=headers)
            except httpx.HTTPError as exc:
                raise IntegrationError("ЮKassa недоступна", code="payment_provider_unavailable") from exc
        if response.status_code >= 400:
            raise IntegrationError(
                "Ошибка ЮKassa", code="payment_provider_error", details={"status": response.status_code}
            )
        return response.json()

    def _to_payment(self, data: dict) -> ProviderPayment:
        amount = data.get("amount", {})
        return ProviderPayment(
            provider_payment_id=data["id"],
            status=STATUS_MAP.get(data.get("status", ""), "pending"),
            amount=from_decimal_string(amount.get("value", "0")),
            currency=amount.get("currency", ""),
            confirmation_url=(data.get("confirmation") or {}).get("confirmation_url"),
            order_id=(data.get("metadata") or {}).get("order_id"),
            raw=data,
        )

    async def create_payment(self, request: CreatePayment) -> ProviderPayment:
        body: dict = {
            "amount": {"value": to_decimal_string(request.amount), "currency": request.currency},
            "capture": True,
            "confirmation": {"type": "redirect", "return_url": request.return_url},
            "description": request.description[:128],
            "metadata": {"order_id": request.order_id, "order_number": request.order_number},
        }
        if request.receipt is not None and get_settings().yookassa_send_receipt:
            body["receipt"] = receipt_payload(request.receipt)
        data = await self._request("POST", "/payments", idempotency_key=request.idempotency_key, json_body=body)
        return self._to_payment(data)

    async def get_payment(self, provider_payment_id: str) -> ProviderPayment:
        return self._to_payment(await self._request("GET", f"/payments/{provider_payment_id}"))

    async def cancel_payment(self, provider_payment_id: str, idempotency_key: str) -> ProviderPayment:
        data = await self._request("POST", f"/payments/{provider_payment_id}/cancel", idempotency_key=idempotency_key)
        return self._to_payment(data)

    async def create_refund(
        self, provider_payment_id: str, amount: int, currency: str, idempotency_key: str, receipt: Receipt | None
    ) -> ProviderRefund:
        body: dict = {
            "payment_id": provider_payment_id,
            "amount": {"value": to_decimal_string(amount), "currency": currency},
        }
        if receipt is not None and get_settings().yookassa_send_receipt:
            body["receipt"] = receipt_payload(receipt)
        data = await self._request("POST", "/refunds", idempotency_key=idempotency_key, json_body=body)
        status = {"succeeded": "succeeded", "canceled": "failed"}.get(data.get("status", ""), "pending")
        return ProviderRefund(data.get("id"), status, amount, data)

    def authenticate_webhook(self, request: WebhookRequest) -> WebhookEvent:
        allowlist = get_settings().yookassa_webhook_ip_allowlist
        if allowlist:
            try:
                ip = ipaddress.ip_address(request.client_ip or "")
            except ValueError as exc:
                raise UnauthorizedError("Webhook source not allowed", code="webhook_source_forbidden") from exc
            if not any(ip in ipaddress.ip_network(net, strict=False) for net in allowlist):
                raise UnauthorizedError("Webhook source not allowed", code="webhook_source_forbidden")
        try:
            payload = json.loads(request.body)
            obj = payload["object"]
            event = str(payload["event"])
        except (ValueError, KeyError, TypeError) as exc:
            raise UnauthorizedError("Malformed notification", code="invalid_webhook") from exc
        payment_id = obj.get("payment_id") if event.startswith("refund.") else obj.get("id")
        return WebhookEvent(
            dedupe_key=f"{event}:{obj.get('id')}:{obj.get('status')}",
            event_type=event,
            provider_payment_id=payment_id,
            payload=payload,
        )

    def webhook_ack(self) -> tuple[str, str]:
        return "{}", "application/json"
