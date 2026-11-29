"""Cart endpoints.

* ``POST /public/cart/validate`` — stateless validation of a client-side cart (storefront contract §4).
* ``/customer/cart/*`` — persistent server cart. Customers are identified by JWT, guests by ``X-Cart-Token``
  (returned once by ``POST /customer/cart``).
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Header, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.context import StoreContext, store_context
from app.core.errors import NotFoundError, UnauthorizedError
from app.core.rate_limit import RateLimit
from app.core.schemas import OkResponse
from app.db.session import get_session
from app.modules.auth.deps import AuthContext, current_customer, optional_customer
from app.modules.cart import service
from app.modules.cart.models import Cart
from app.modules.cart.presenters import validation_out
from app.modules.cart.schemas import (
    CartItemAdd,
    CartItemUpdate,
    CartOut,
    CartValidateRequest,
    CartValidationOut,
    GuestCartCreated,
    PromoApply,
)
from app.modules.checkout.pricing import LineInput, price_lines

public_router = APIRouter(tags=["public: cart"])
router = APIRouter(prefix="/cart", tags=["customer: cart"])

CartToken = Header(None, alias="X-Cart-Token", max_length=100, description="Токен гостевой корзины")


@public_router.post("/cart/validate", response_model=CartValidationOut, summary="Проверка корзины (без сохранения)")
async def validate_cart(
    body: CartValidateRequest,
    ctx: StoreContext = Depends(store_context),
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("cart_validate", 120, 60)),
):
    quote = await price_lines(session, [LineInput(line.variant_id, line.quantity) for line in body.lines], ctx)
    return validation_out(quote, ctx)


async def resolve_cart(
    session: AsyncSession, auth: AuthContext | None, cart_token: str | None, market: str, *, create: bool = True
) -> Cart:
    if auth is not None:
        cart = await service.user_cart(session, auth.user.id, market, create=create)
    elif cart_token:
        cart = await service.guest_cart(session, cart_token)
    else:
        raise UnauthorizedError("Нужна авторизация или X-Cart-Token", code="cart_token_required")
    if cart is None:
        raise NotFoundError("Корзина не найдена", code="cart_not_found")
    return cart


@router.post(
    "",
    response_model=GuestCartCreated | CartOut,
    status_code=status.HTTP_201_CREATED,
    summary="Создать гостевую корзину (или получить корзину аккаунта)",
)
async def create_cart(
    ctx: StoreContext = Depends(store_context),
    auth: AuthContext | None = Depends(optional_customer),
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("cart_create", 30, 60)),
):
    if auth is not None:
        cart = await service.user_cart(session, auth.user.id, ctx.market.code)
        assert cart is not None
        out = await service.cart_out(session, cart, ctx, auth.user)
        await session.commit()
        return out
    cart, token = await service.create_guest_cart(session, ctx.market.code)
    out = await service.cart_out(session, cart, ctx, None)
    await session.commit()
    return GuestCartCreated(cart_token=token, cart=out)


@router.get("", response_model=CartOut)
async def get_cart(
    ctx: StoreContext = Depends(store_context),
    auth: AuthContext | None = Depends(optional_customer),
    cart_token: str | None = CartToken,
    session: AsyncSession = Depends(get_session),
):
    cart = await resolve_cart(session, auth, cart_token, ctx.market.code)
    out = await service.cart_out(session, cart, ctx, auth.user if auth else None)
    await session.commit()
    return out


@router.post("/items", response_model=CartOut)
async def add_item(
    body: CartItemAdd,
    ctx: StoreContext = Depends(store_context),
    auth: AuthContext | None = Depends(optional_customer),
    cart_token: str | None = CartToken,
    session: AsyncSession = Depends(get_session),
):
    cart = await resolve_cart(session, auth, cart_token, ctx.market.code)
    await service.set_quantity(session, cart, body.variant_id, body.quantity, add=True)
    out = await service.cart_out(session, cart, ctx, auth.user if auth else None)
    await session.commit()
    return out


@router.patch("/items/{variant_id}", response_model=CartOut)
async def update_item(
    variant_id: str,
    body: CartItemUpdate,
    ctx: StoreContext = Depends(store_context),
    auth: AuthContext | None = Depends(optional_customer),
    cart_token: str | None = CartToken,
    session: AsyncSession = Depends(get_session),
):
    cart = await resolve_cart(session, auth, cart_token, ctx.market.code)
    await service.set_quantity(session, cart, variant_id, body.quantity, add=False)
    out = await service.cart_out(session, cart, ctx, auth.user if auth else None)
    await session.commit()
    return out


@router.delete("/items/{variant_id}", response_model=CartOut)
async def remove_item(
    variant_id: str,
    ctx: StoreContext = Depends(store_context),
    auth: AuthContext | None = Depends(optional_customer),
    cart_token: str | None = CartToken,
    session: AsyncSession = Depends(get_session),
):
    cart = await resolve_cart(session, auth, cart_token, ctx.market.code)
    await service.remove_item(cart, variant_id)
    out = await service.cart_out(session, cart, ctx, auth.user if auth else None)
    await session.commit()
    return out


@router.delete("", response_model=CartOut, summary="Очистить корзину")
async def clear_cart(
    ctx: StoreContext = Depends(store_context),
    auth: AuthContext | None = Depends(optional_customer),
    cart_token: str | None = CartToken,
    session: AsyncSession = Depends(get_session),
):
    cart = await resolve_cart(session, auth, cart_token, ctx.market.code)
    service.clear(cart)
    out = await service.cart_out(session, cart, ctx, auth.user if auth else None)
    await session.commit()
    return out


@router.post("/promo", response_model=CartOut, summary="Применить промокод")
async def apply_promo(
    body: PromoApply,
    ctx: StoreContext = Depends(store_context),
    auth: AuthContext | None = Depends(optional_customer),
    cart_token: str | None = CartToken,
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("promo_apply", 20, 60)),
):
    cart = await resolve_cart(session, auth, cart_token, ctx.market.code)
    await service.apply_promo(session, cart, body.code, ctx, auth.user if auth else None)
    out = await service.cart_out(session, cart, ctx, auth.user if auth else None)
    await session.commit()
    return out


@router.delete("/promo", response_model=CartOut)
async def remove_promo(
    ctx: StoreContext = Depends(store_context),
    auth: AuthContext | None = Depends(optional_customer),
    cart_token: str | None = CartToken,
    session: AsyncSession = Depends(get_session),
):
    cart = await resolve_cart(session, auth, cart_token, ctx.market.code)
    cart.promo_code = None
    out = await service.cart_out(session, cart, ctx, auth.user if auth else None)
    await session.commit()
    return out


@router.post("/merge", response_model=CartOut, summary="Перенести гостевую корзину в аккаунт после входа")
async def merge_cart(
    ctx: StoreContext = Depends(store_context),
    auth: AuthContext = Depends(current_customer),
    cart_token: str | None = CartToken,
    session: AsyncSession = Depends(get_session),
):
    if cart_token:
        cart = await service.merge_guest_into_user(session, cart_token, auth.user, ctx.market.code)
    else:
        cart = await resolve_cart(session, auth, None, ctx.market.code)
    out = await service.cart_out(session, cart, ctx, auth.user)
    await session.commit()
    return out


__all__ = ["OkResponse", "public_router", "resolve_cart", "router"]
