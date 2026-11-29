"""The single server-side pricing service.

Cart, checkout preview and order submit all call ``price_lines``. The client only ever sends
``variantId + quantity``; prices, discounts, shipping and totals are always computed here.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.context import StoreContext
from app.integrations.shipping import ShippingQuote
from app.modules.catalog.models import Product, ProductStatus, ProductVariant, VariantStatus
from app.modules.catalog.prices import resolve_price
from app.modules.catalog.service import availability
from app.modules.promotions import service as promotions
from app.modules.promotions.service import PricedLine, PromoResult
from app.modules.shipping import service as shipping
from app.modules.shipping.models import ShippingMethod

LINE_OK = "ok"
LINE_ADJUSTED = "quantity_adjusted"
LINE_OUT_OF_STOCK = "out_of_stock"
LINE_NO_PRICE = "price_unavailable"
LINE_NOT_FOUND = "not_found"


@dataclass
class LineInput:
    variant_id: str
    quantity: int


@dataclass
class Alternative:
    variant_id: uuid.UUID
    size_code: str
    size: object
    available: int


@dataclass
class QuotedLine:
    variant_id: str
    requested_quantity: int
    quantity: int
    available: int
    status: str
    product: Product | None = None
    variant: ProductVariant | None = None
    unit_price: int | None = None
    compare_at: int | None = None
    discount: int = 0
    alternatives: list[Alternative] = field(default_factory=list)

    @property
    def sellable(self) -> bool:
        return self.status in (LINE_OK, LINE_ADJUSTED) and self.quantity > 0 and self.unit_price is not None

    @property
    def line_subtotal(self) -> int | None:
        if self.unit_price is None or self.quantity <= 0:
            return None
        return self.unit_price * self.quantity

    @property
    def line_total(self) -> int | None:
        subtotal = self.line_subtotal
        return None if subtotal is None else subtotal - self.discount


@dataclass
class Quote:
    currency: str
    lines: list[QuotedLine]
    promo: PromoResult | None = None
    shipping_method: ShippingMethod | None = None
    shipping: ShippingQuote | None = None
    validated_at: datetime = field(default_factory=lambda: datetime.now(UTC))

    @property
    def priced_lines(self) -> list[QuotedLine]:
        return [line for line in self.lines if line.sellable]

    @property
    def subtotal(self) -> int | None:
        priced = self.priced_lines
        return sum(line.line_subtotal or 0 for line in priced) if priced else None

    @property
    def discount(self) -> int:
        return self.promo.discount if self.promo and self.promo.applied else 0

    @property
    def goods_total(self) -> int | None:
        return None if self.subtotal is None else self.subtotal - self.discount

    @property
    def shipping_amount(self) -> int | None:
        return self.shipping.amount if self.shipping else None

    @property
    def shipping_is_final(self) -> bool:
        return bool(self.shipping and self.shipping.is_final)

    @property
    def total(self) -> int | None:
        goods = self.goods_total
        if goods is None:
            return None
        return max(0, goods + (self.shipping_amount or 0))

    @property
    def item_count(self) -> int:
        return sum(line.quantity for line in self.lines if line.status in (LINE_OK, LINE_ADJUSTED))

    @property
    def is_checkout_ready(self) -> bool:
        return bool(self.lines) and all(line.status == LINE_OK for line in self.lines)


def merge_lines(lines: list[LineInput]) -> list[LineInput]:
    settings = get_settings()
    merged: dict[str, int] = {}
    for line in lines:
        merged[line.variant_id] = merged.get(line.variant_id, 0) + max(0, line.quantity)
    return [
        LineInput(vid, min(qty, settings.max_line_quantity))
        for vid, qty in list(merged.items())[: settings.max_cart_lines]
        if qty > 0
    ]


def _parse_uuid(value: str) -> uuid.UUID | None:
    try:
        return uuid.UUID(value)
    except (ValueError, TypeError):
        return None


async def price_lines(
    session: AsyncSession,
    raw_lines: list[LineInput],
    ctx: StoreContext,
    *,
    promo_code: str | None = None,
    customer_key: str | None = None,
    shipping_method_code: str | None = None,
    region: str | None = None,
) -> Quote:
    lines = merge_lines(raw_lines)
    ids = [vid for line in lines if (vid := _parse_uuid(line.variant_id))]
    variants = (
        {v.id: v for v in (await session.scalars(select(ProductVariant).where(ProductVariant.id.in_(ids)))).all()}
        if ids
        else {}
    )
    products: dict[uuid.UUID, Product] = {}
    if variants:
        products = {
            p.id: p
            for p in (
                await session.scalars(select(Product).where(Product.id.in_({v.product_id for v in variants.values()})))
            )
            .unique()
            .all()
        }
    all_variant_ids = [v.id for p in products.values() for v in p.variants]
    stock = await availability(session, all_variant_ids)

    quote = Quote(currency=ctx.currency, lines=[])
    for line in lines:
        vid = _parse_uuid(line.variant_id)
        variant = variants.get(vid) if vid else None
        product = products.get(variant.product_id) if variant else None
        if (
            variant is None
            or product is None
            or variant.status != VariantStatus.active
            or product.status != ProductStatus.published
        ):
            quote.lines.append(QuotedLine(line.variant_id, line.quantity, 0, 0, LINE_NOT_FOUND))
            continue
        available = stock.get(variant.id, 0)
        price = resolve_price(product, variant, ctx.currency)
        if price is None:
            status, quantity = LINE_NO_PRICE, 0
        elif available <= 0:
            status, quantity = LINE_OUT_OF_STOCK, 0
        elif available < line.quantity:
            status, quantity = LINE_ADJUSTED, available
        else:
            status, quantity = LINE_OK, line.quantity
        alternatives = [
            Alternative(v.id, v.size.code, v.size, stock.get(v.id, 0))
            for v in sorted(product.variants, key=lambda x: x.size.sort_order)
            if v.color_id == variant.color_id and v.id != variant.id and v.status == VariantStatus.active
        ]
        quote.lines.append(
            QuotedLine(
                variant_id=str(variant.id),
                requested_quantity=line.quantity,
                quantity=quantity,
                available=available,
                status=status,
                product=product,
                variant=variant,
                unit_price=price.amount if price else None,
                compare_at=price.compare_at if price else None,
                alternatives=alternatives,
            )
        )

    if promo_code:
        promotion = await promotions.find_promotion(session, promo_code)
        uses = await promotions.customer_usage(session, promotion.id, customer_key) if promotion else 0
        priced = [
            PricedLine(
                index=i, product_id=line.product.id, category_id=line.product.category_id, amount=line.line_subtotal
            )
            for i, line in enumerate(quote.lines)
            if line.sellable and line.product is not None and line.line_subtotal is not None
        ]
        quote.promo = promotions.evaluate(promotion, promo_code, priced, ctx.currency, customer_uses=uses)
        if quote.promo.applied:
            for index, amount in quote.promo.allocations.items():
                quote.lines[index].discount = amount

    if shipping_method_code:
        method = await shipping.get_method(session, ctx.market.code, shipping_method_code)
        if method is not None:
            quote.shipping_method = method
            available, _ = shipping.availability_of(method, ctx.locale)
            if available:
                quote.shipping = shipping.quote(method, region, ctx.market.code, quote.goods_total or 0)
    return quote
