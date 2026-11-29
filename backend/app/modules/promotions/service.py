"""Promo codes. Evaluation is pure (used by cart/preview/submit); redemption locks the promotion row so
concurrent orders cannot exceed usage limits or "once per customer"."""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError
from app.modules.promotions.models import (
    DiscountKind,
    Promotion,
    PromotionRedemption,
    PromotionScope,
    RedemptionStatus,
)

PROMO_MESSAGES = {
    "applied": "Промокод применён",
    "not_found": "Промокод не найден",
    "inactive": "Промокод не действует",
    "not_started": "Промокод ещё не действует",
    "expired": "Срок действия промокода истёк",
    "usage_limit_reached": "Лимит использований промокода исчерпан",
    "already_used": "Вы уже использовали этот промокод",
    "min_order_not_met": "Сумма заказа меньше минимальной для промокода",
    "not_applicable": "Промокод не распространяется на товары в корзине",
    "currency_mismatch": "Промокод не действует для валюты этого рынка",
}


@dataclass
class PricedLine:
    """Minimal line info needed for discount allocation."""

    index: int
    product_id: uuid.UUID
    category_id: uuid.UUID
    amount: int  # unit_price * quantity


@dataclass
class PromoResult:
    code: str
    status: str
    discount: int = 0
    allocations: dict[int, int] = field(default_factory=dict)
    promotion: Promotion | None = None

    @property
    def applied(self) -> bool:
        return self.status == "applied"

    @property
    def message(self) -> str:
        return PROMO_MESSAGES.get(self.status, self.status)


def normalize_code(code: str) -> str:
    return code.strip().upper()[:40]


async def find_promotion(session: AsyncSession, code: str, *, lock: bool = False) -> Promotion | None:
    stmt = select(Promotion).where(func.upper(Promotion.code) == normalize_code(code))
    if lock:
        stmt = stmt.with_for_update()
    return await session.scalar(stmt)


async def customer_usage(session: AsyncSession, promotion_id: uuid.UUID, customer_key: str | None) -> int:
    if not customer_key:
        return 0
    return int(
        await session.scalar(
            select(func.count())
            .select_from(PromotionRedemption)
            .where(
                PromotionRedemption.promotion_id == promotion_id,
                PromotionRedemption.customer_key == customer_key,
                PromotionRedemption.status == RedemptionStatus.active,
            )
        )
        or 0
    )


def _allocate(total_discount: int, lines: list[PricedLine]) -> dict[int, int]:
    """Largest-remainder proportional allocation; the sum equals total_discount exactly."""
    base = sum(line.amount for line in lines)
    if base <= 0 or total_discount <= 0:
        return {}
    shares = {line.index: total_discount * line.amount // base for line in lines}
    remainder = total_discount - sum(shares.values())
    ranked = sorted(lines, key=lambda line: (total_discount * line.amount) % base, reverse=True)
    for line in ranked[:remainder]:
        shares[line.index] += 1
    return shares


def evaluate(
    promotion: Promotion | None,
    code: str,
    lines: list[PricedLine],
    currency: str,
    *,
    customer_uses: int = 0,
    now: datetime | None = None,
) -> PromoResult:
    code = normalize_code(code)
    if promotion is None:
        return PromoResult(code, "not_found")
    now = now or datetime.now(UTC)
    if not promotion.is_active:
        return PromoResult(code, "inactive")
    if promotion.starts_at and promotion.starts_at > now:
        return PromoResult(code, "not_started")
    if promotion.ends_at and promotion.ends_at <= now:
        return PromoResult(code, "expired")
    if promotion.usage_limit is not None and promotion.usage_count >= promotion.usage_limit:
        return PromoResult(code, "usage_limit_reached")
    if promotion.per_customer_limit is not None and customer_uses >= promotion.per_customer_limit:
        return PromoResult(code, "already_used")
    if promotion.currency and promotion.currency != currency:
        return PromoResult(code, "currency_mismatch")

    if promotion.scope == PromotionScope.categories:
        allowed = set(promotion.category_ids)
        eligible = [line for line in lines if line.category_id in allowed]
    elif promotion.scope == PromotionScope.products:
        allowed = set(promotion.product_ids)
        eligible = [line for line in lines if line.product_id in allowed]
    else:
        eligible = list(lines)
    eligible_total = sum(line.amount for line in eligible)
    order_total = sum(line.amount for line in lines)
    if promotion.min_order_amount is not None and order_total < promotion.min_order_amount:
        return PromoResult(code, "min_order_not_met")
    if eligible_total <= 0:
        return PromoResult(code, "not_applicable")

    discount = eligible_total * promotion.value // 100 if promotion.kind == DiscountKind.percent else promotion.value
    if promotion.max_discount_amount is not None:
        discount = min(discount, promotion.max_discount_amount)
    discount = max(0, min(discount, eligible_total))  # never below zero, never more than the goods cost
    return PromoResult(code, "applied", discount, _allocate(discount, eligible), promotion)


async def redeem(
    session: AsyncSession,
    *,
    promotion_id: uuid.UUID,
    order_id: uuid.UUID,
    user_id: uuid.UUID | None,
    customer_key: str,
    discount: int,
) -> None:
    """Called inside the order transaction. The row lock serializes concurrent redemptions."""
    promotion = await session.scalar(select(Promotion).where(Promotion.id == promotion_id).with_for_update())
    if promotion is None or not promotion.is_active:
        raise ConflictError("Промокод больше не действует", code="promo_invalid")
    if promotion.usage_limit is not None and promotion.usage_count >= promotion.usage_limit:
        raise ConflictError(PROMO_MESSAGES["usage_limit_reached"], code="promo_usage_limit_reached")
    if (
        promotion.per_customer_limit is not None
        and await customer_usage(session, promotion.id, customer_key) >= promotion.per_customer_limit
    ):
        raise ConflictError(PROMO_MESSAGES["already_used"], code="promo_already_used")
    promotion.usage_count += 1
    session.add(
        PromotionRedemption(
            promotion_id=promotion.id,
            order_id=order_id,
            user_id=user_id,
            customer_key=customer_key,
            discount_amount=discount,
        )
    )


async def cancel_redemption(session: AsyncSession, order_id: uuid.UUID) -> None:
    redemption = await session.scalar(
        select(PromotionRedemption)
        .where(PromotionRedemption.order_id == order_id, PromotionRedemption.status == RedemptionStatus.active)
        .with_for_update()
    )
    if redemption is None:
        return
    redemption.status = RedemptionStatus.cancelled
    promotion = await session.scalar(select(Promotion).where(Promotion.id == redemption.promotion_id).with_for_update())
    if promotion and promotion.usage_count > 0:
        promotion.usage_count -= 1
