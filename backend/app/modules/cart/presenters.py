from __future__ import annotations

from app.core.context import StoreContext
from app.core.i18n import tr
from app.core.schemas import Money
from app.modules.cart.schemas import (
    AlternativeOut,
    CartValidationOut,
    LineProduct,
    PromoOut,
    ValidatedLine,
)
from app.modules.catalog.service import _image_out, _ordered_images, size_label
from app.modules.checkout.pricing import Quote, QuotedLine


def _money(amount: int | None, currency: str) -> Money | None:
    return None if amount is None else Money(amount=amount, currency=currency)


def line_out(line: QuotedLine, ctx: StoreContext) -> ValidatedLine:
    product, variant = line.product, line.variant
    product_dto = None
    if product is not None and variant is not None:
        name = tr(product, "name", ctx.locale)
        images = [i for i in _ordered_images(product) if i.color_id in (None, variant.color_id)]
        product_dto = LineProduct(
            slug=product.slug,
            name=name,
            sku=variant.sku,
            image=_image_out(images[0], name, 0, ctx.locale) if images else None,
            tone=product.tone,
            color_name=tr(variant.color, "name", ctx.locale),
            size_label=size_label(variant.size, ctx.locale),
        )
    sellable = line.status in ("ok", "quantity_adjusted")
    return ValidatedLine(
        variant_id=line.variant_id,
        product_id=str(product.id) if product else None,
        requested_quantity=line.requested_quantity,
        quantity=line.quantity if sellable else 0,
        available=line.available,
        status=line.status,  # type: ignore[arg-type]
        product=product_dto,
        unit_price=_money(line.unit_price, ctx.currency),
        compare_at_price=_money(line.compare_at, ctx.currency),
        line_total=_money(line.line_subtotal, ctx.currency) if sellable else None,
        discount=_money(line.discount, ctx.currency) if line.discount else None,
        alternatives=[
            AlternativeOut(
                variant_id=str(a.variant_id),
                size_id=a.size_code,
                size_label=size_label(a.size, ctx.locale),
                available=a.available,
            )
            for a in line.alternatives
        ],
    )


def validation_out(quote: Quote, ctx: StoreContext) -> CartValidationOut:
    """``subtotal`` = sum of ``lineTotal`` (before promo); promo discount is reported separately."""
    lines = [line_out(line, ctx) for line in quote.lines]
    return CartValidationOut(
        lines=lines,
        subtotal=_money(quote.subtotal, ctx.currency),
        item_count=quote.item_count,
        is_checkout_ready=quote.is_checkout_ready,
        validated_at=quote.validated_at,
    )


def promo_out(quote: Quote, ctx: StoreContext) -> PromoOut | None:
    if quote.promo is None:
        return None
    return PromoOut(
        code=quote.promo.code,
        status=quote.promo.status,
        message=quote.promo.message,
        discount=_money(quote.discount, ctx.currency) if quote.promo.applied else None,
    )
