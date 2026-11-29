"""Order DTOs. ``OrderOut`` is a superset of the storefront contract's Order (API_CONTRACT.md §5)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import Field

from app.core.schemas import CamelModel, Money


class OrderItemOut(CamelModel):
    variant_id: str
    product_id: str
    slug: str
    name: str
    sku: str
    color_name: str
    size_label: str
    quantity: int
    unit_price: Money
    discount: Money | None = None
    line_total: Money = Field(description="Цена × количество (до скидки по промокоду)")
    image_url: str | None = None


class RecipientOut(CamelModel):
    name: str
    phone: str
    email: str = ""
    address_summary: str


class PaymentInfoOut(CamelModel):
    kind: str
    status: str
    required: bool = Field(description="Нужно ли покупателю пройти онлайн-оплату")
    redirect_url: str | None = None


class ShipmentOut(CamelModel):
    status: str
    carrier_name: str | None = None
    tracking_number: str | None = None
    tracking_url: str | None = None
    shipped_at: datetime | None = None
    delivered_at: datetime | None = None


class StatusEventOut(CamelModel):
    status: str
    at: datetime


class OrderOut(CamelModel):
    id: str
    number: str
    status: Literal["pending_confirmation", "confirmed", "cancelled", "failed"] = Field(
        description="Укрупнённый статус для витрины (контракт)"
    )
    lifecycle_status: str = Field(description="Детальный статус заказа (state machine)")
    payment_status: str
    fulfillment_status: str
    is_demo: bool = False
    market: str
    created_at: datetime
    items: list[OrderItemOut]
    subtotal: Money
    discount: Money | None = None
    promo_code: str | None = None
    shipping: Money | None
    shipping_is_final: bool = True
    total: Money
    shipping_method_title: str
    payment_method_title: str
    recipient: RecipientOut
    comment: str = ""
    payment: PaymentInfoOut
    shipments: list[ShipmentOut] = []
    history: list[StatusEventOut] = []
    can_cancel: bool = False
    can_request_return: bool = False


class OrderSubmitted(OrderOut):
    order_token: str | None = Field(
        None, description="Только для гостевого заказа: секрет доступа к заказу. Также в заголовке X-Order-Token"
    )


class OrderSummaryOut(CamelModel):
    id: str
    number: str
    status: Literal["pending_confirmation", "confirmed", "cancelled", "failed"]
    lifecycle_status: str
    payment_status: str
    created_at: datetime
    total: Money
    item_count: int
