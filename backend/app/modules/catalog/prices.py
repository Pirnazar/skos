"""Effective price resolution: variant override → product price → none (no price in this currency)."""

from __future__ import annotations

from dataclasses import dataclass

from app.modules.catalog.models import Product, ProductVariant


@dataclass(frozen=True)
class ResolvedPrice:
    amount: int
    compare_at: int | None


def resolve_price(product: Product, variant: ProductVariant, currency: str) -> ResolvedPrice | None:
    for price in variant.prices:
        if price.currency == currency:
            return ResolvedPrice(price.amount, _valid_compare(price.amount, price.compare_at_amount))
    for price in product.prices:
        if price.currency == currency:
            return ResolvedPrice(price.amount, _valid_compare(price.amount, price.compare_at_amount))
    return None


def _valid_compare(amount: int, compare_at: int | None) -> int | None:
    return compare_at if compare_at is not None and compare_at > amount else None
