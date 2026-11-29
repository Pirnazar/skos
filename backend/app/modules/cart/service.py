"""Persistent server cart for guests (opaque token) and customers (one cart per user)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.context import StoreContext
from app.core.crypto import subject_key
from app.core.errors import ConflictError, NotFoundError, ValidationFailed
from app.core.schemas import Money
from app.core.security import generate_token, hash_token
from app.modules.cart.models import Cart, CartItem
from app.modules.cart.presenters import promo_out, validation_out
from app.modules.cart.schemas import CartOut
from app.modules.catalog.models import Product, ProductStatus, ProductVariant, VariantStatus
from app.modules.catalog.service import availability
from app.modules.checkout.pricing import LineInput, Quote, price_lines
from app.modules.users.models import User

GUEST_CART_DAYS = 30
HARD_PROMO_ERRORS = {
    "not_found",
    "inactive",
    "expired",
    "not_started",
    "usage_limit_reached",
    "already_used",
    "currency_mismatch",
}


def _expiry() -> datetime:
    return datetime.now(UTC) + timedelta(days=GUEST_CART_DAYS)


async def create_guest_cart(session: AsyncSession, market: str) -> tuple[Cart, str]:
    token = generate_token(32)
    cart = Cart(token_hash=hash_token(token), market=market, expires_at=_expiry(), items=[])
    session.add(cart)
    await session.flush()
    return cart, token


async def guest_cart(session: AsyncSession, token: str) -> Cart | None:
    cart = await session.scalar(select(Cart).where(Cart.token_hash == hash_token(token), Cart.user_id.is_(None)))
    if cart and cart.expires_at and cart.expires_at <= datetime.now(UTC):
        return None
    return cart


async def user_cart(session: AsyncSession, user_id: uuid.UUID, market: str, *, create: bool = True) -> Cart | None:
    cart = await session.scalar(select(Cart).where(Cart.user_id == user_id))
    if cart is None and create:
        cart = Cart(user_id=user_id, market=market, items=[])
        session.add(cart)
        await session.flush()
    return cart


async def _sellable_variant(session: AsyncSession, variant_id: str) -> ProductVariant:
    try:
        vid = uuid.UUID(variant_id)
    except ValueError as exc:
        raise NotFoundError("Вариант товара не найден", code="variant_not_found") from exc
    variant = await session.get(ProductVariant, vid)
    if variant is None or variant.status != VariantStatus.active:
        raise NotFoundError("Вариант товара не найден", code="variant_not_found")
    product = await session.get(Product, variant.product_id)
    if product is None or product.status != ProductStatus.published:
        raise NotFoundError("Вариант товара не найден", code="variant_not_found")
    return variant


def _touch(cart: Cart) -> None:
    cart.updated_at = datetime.now(UTC)
    if cart.user_id is None:
        cart.expires_at = _expiry()


async def set_quantity(session: AsyncSession, cart: Cart, variant_id: str, quantity: int, *, add: bool) -> None:
    variant = await _sellable_variant(session, variant_id)
    item = next((i for i in cart.items if i.variant_id == variant.id), None)
    new_qty = (item.quantity if item and add else 0) + quantity
    if new_qty <= 0:
        if item:
            cart.items.remove(item)
        _touch(cart)
        return
    settings = get_settings()
    if new_qty > settings.max_line_quantity:
        raise ValidationFailed("Слишком большое количество", field_errors={"quantity": ["max"]})
    available = (await availability(session, [variant.id])).get(variant.id, 0)
    if available < new_qty:
        raise ConflictError(
            "Недостаточно товара на складе", code="insufficient_stock", details={"available": available}
        )
    if item:
        item.quantity = new_qty
    else:
        if len(cart.items) >= settings.max_cart_lines:
            raise ValidationFailed("Слишком много позиций в корзине", code="cart_too_large")
        cart.items.append(CartItem(variant_id=variant.id, quantity=new_qty))
    _touch(cart)


async def remove_item(cart: Cart, variant_id: str) -> None:
    item = next((i for i in cart.items if str(i.variant_id) == variant_id), None)
    if item is None:
        raise NotFoundError("Позиция не найдена в корзине")
    cart.items.remove(item)
    _touch(cart)


def clear(cart: Cart) -> None:
    cart.items.clear()
    cart.promo_code = None
    _touch(cart)


def customer_key_for(user: User | None) -> str | None:
    return subject_key(user.email) if user else None


async def quote_cart(session: AsyncSession, cart: Cart, ctx: StoreContext, user: User | None) -> Quote:
    return await price_lines(
        session,
        [LineInput(str(i.variant_id), i.quantity) for i in cart.items],
        ctx,
        promo_code=cart.promo_code,
        customer_key=customer_key_for(user),
    )


async def apply_promo(session: AsyncSession, cart: Cart, code: str, ctx: StoreContext, user: User | None) -> None:
    cart.promo_code = code.strip().upper()
    quote = await quote_cart(session, cart, ctx, user)
    if quote.promo and quote.promo.status in HARD_PROMO_ERRORS:
        cart.promo_code = None
        raise ValidationFailed(
            quote.promo.message, code=f"promo_{quote.promo.status}", field_errors={"code": [quote.promo.status]}
        )
    _touch(cart)


async def merge_guest_into_user(session: AsyncSession, token: str, user: User, market: str) -> Cart:
    """After login: guest lines are added to the account cart (capped by max quantity); guest cart is deleted."""
    target = await user_cart(session, user.id, market)
    assert target is not None
    source = await guest_cart(session, token)
    if source is None:
        return target
    limit = get_settings().max_line_quantity
    for item in source.items:
        existing = next((i for i in target.items if i.variant_id == item.variant_id), None)
        if existing:
            existing.quantity = min(limit, existing.quantity + item.quantity)
        elif len(target.items) < get_settings().max_cart_lines:
            target.items.append(CartItem(variant_id=item.variant_id, quantity=item.quantity))
    if source.promo_code and not target.promo_code:
        target.promo_code = source.promo_code
    await session.execute(delete(Cart).where(Cart.id == source.id))
    _touch(target)
    return target


async def cart_out(session: AsyncSession, cart: Cart, ctx: StoreContext, user: User | None) -> CartOut:
    if cart.market != ctx.market.code:
        cart.market = ctx.market.code
    quote = await quote_cart(session, cart, ctx, user)
    base = validation_out(quote, ctx)
    return CartOut(
        **base.model_dump(),
        id=str(cart.id),
        market=cart.market,
        discount=Money(amount=quote.discount, currency=ctx.currency) if quote.discount else None,
        total=Money(amount=quote.goods_total, currency=ctx.currency) if quote.goods_total is not None else None,
        promo=promo_out(quote, ctx),
    )
