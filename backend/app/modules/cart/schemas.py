from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import Field

from app.core.schemas import CamelModel, Money
from app.modules.catalog.schemas import ImageOut


class CartLineIn(CamelModel):
    variant_id: str = Field(min_length=1, max_length=64)
    quantity: int = Field(ge=1, le=99)


class CartValidateRequest(CamelModel):
    lines: list[CartLineIn] = Field(max_length=50)


class LineProduct(CamelModel):
    slug: str
    name: str
    sku: str
    image: ImageOut | None
    tone: str | None = None
    color_name: str
    size_label: str


class AlternativeOut(CamelModel):
    variant_id: str
    size_id: str
    size_label: str
    available: int


class ValidatedLine(CamelModel):
    variant_id: str
    product_id: str | None
    requested_quantity: int
    quantity: int
    available: int
    status: Literal["ok", "quantity_adjusted", "out_of_stock", "price_unavailable", "not_found"]
    product: LineProduct | None
    unit_price: Money | None
    compare_at_price: Money | None = None
    line_total: Money | None
    discount: Money | None = None
    alternatives: list[AlternativeOut] = []


class CartValidationOut(CamelModel):
    """Contract §4: CartValidation. ``isCheckoutReady`` is true only if every line is ``ok``."""

    lines: list[ValidatedLine]
    subtotal: Money | None
    item_count: int
    is_checkout_ready: bool
    validated_at: datetime


class PromoOut(CamelModel):
    code: str
    status: str
    message: str
    discount: Money | None = None


class CartOut(CartValidationOut):
    """Persistent server cart (customer API)."""

    id: str
    market: str
    discount: Money | None = None
    total: Money | None = None
    promo: PromoOut | None = None


class CartItemAdd(CamelModel):
    variant_id: str = Field(min_length=1, max_length=64)
    quantity: int = Field(1, ge=1, le=99)


class CartItemUpdate(CamelModel):
    quantity: int = Field(ge=0, le=99, description="0 — удалить позицию")


class PromoApply(CamelModel):
    code: str = Field(min_length=1, max_length=40)


class GuestCartCreated(CamelModel):
    cart_token: str = Field(description="Секретный идентификатор гостевой корзины. Передавайте в X-Cart-Token")
    cart: CartOut
