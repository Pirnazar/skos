"""Checkout & order endpoints for the storefront (public/guest) and for signed-in customers."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Query, Request, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.context import StoreContext, store_context
from app.core.errors import NotFoundError
from app.core.rate_limit import RateLimit, end_user_ip
from app.core.schemas import Page
from app.db.session import get_session
from app.db.utils import paginate
from app.modules.admin.audit import Actor
from app.modules.auth.deps import AuthContext, current_customer, optional_customer
from app.modules.cart.router import resolve_cart
from app.modules.checkout import service
from app.modules.checkout.pricing import LineInput
from app.modules.checkout.schemas import CheckoutDraft, PaymentMethodOut, PaymentStartOut, PreviewOut, PreviewRequest
from app.modules.orders import service as orders
from app.modules.orders.models import ActorType, Order, OrderStatus
from app.modules.orders.schemas import OrderOut, OrderSubmitted, OrderSummaryOut
from app.modules.orders.state import CUSTOMER_CANCELLABLE
from app.modules.payments import methods as payment_methods
from app.modules.payments import service as payments
from app.modules.shipping import service as shipping
from app.modules.shipping.service import PickupPointOut, ShippingMethodOut

public_router = APIRouter(tags=["public: checkout"])
customer_router = APIRouter(tags=["customer: checkout & orders"])

IdempotencyKey = Header(None, alias="Idempotency-Key", max_length=100)
OrderToken = Header(None, alias="X-Order-Token", max_length=100, description="Токен доступа к гостевому заказу")
CartToken = Header(None, alias="X-Cart-Token", max_length=100)


# ── Reference data ───────────────────────────────────────────────────────────


@public_router.get("/shipping-methods", response_model=list[ShippingMethodOut])
async def shipping_methods(ctx: StoreContext = Depends(store_context), session: AsyncSession = Depends(get_session)):
    return await shipping.list_methods(session, ctx)


@public_router.get("/shipping-methods/{code}/pickup-points", response_model=list[PickupPointOut])
async def pickup_points(
    code: str,
    city: Annotated[str | None, Query(max_length=120)] = None,
    ctx: StoreContext = Depends(store_context),
    session: AsyncSession = Depends(get_session),
):
    method = await shipping.get_method(session, ctx.market.code, code)
    if method is None:
        raise NotFoundError("Способ доставки не найден")
    return [PickupPointOut(**p.__dict__) for p in shipping.pickup_points(method, city)]


@public_router.get("/payment-methods", response_model=list[PaymentMethodOut])
async def list_payment_methods(
    ctx: StoreContext = Depends(store_context), session: AsyncSession = Depends(get_session)
):
    return await payment_methods.list_methods(session, ctx)


# ── Preview ──────────────────────────────────────────────────────────────────


async def _preview(session, body: PreviewRequest, ctx, auth, cart_token) -> PreviewOut:  # type: ignore[no-untyped-def]
    if body.lines is not None:
        lines = [LineInput(line.variant_id, line.quantity) for line in body.lines]
    else:
        cart = await resolve_cart(session, auth, cart_token, ctx.market.code, create=False)
        lines = [LineInput(str(i.variant_id), i.quantity) for i in cart.items]
        body.promo_code = body.promo_code or cart.promo_code
    return await service.preview(session, body, ctx, lines=lines, user=auth.user if auth else None)


@public_router.post("/checkout/preview", response_model=PreviewOut, summary="Предпросмотр заказа без создания")
async def public_preview(
    body: PreviewRequest,
    ctx: StoreContext = Depends(store_context),
    auth: AuthContext | None = Depends(optional_customer),
    cart_token: str | None = CartToken,
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("checkout_preview", 60, 60)),
):
    return await _preview(session, body, ctx, auth, cart_token)


@customer_router.post("/checkout/preview", response_model=PreviewOut, summary="Предпросмотр заказа без создания")
async def customer_preview(
    body: PreviewRequest,
    ctx: StoreContext = Depends(store_context),
    auth: AuthContext | None = Depends(optional_customer),
    cart_token: str | None = CartToken,
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("checkout_preview", 60, 60)),
):
    return await _preview(session, body, ctx, auth, cart_token)


# ── Submit ───────────────────────────────────────────────────────────────────


async def _submit(request: Request, response: Response, draft, ctx, auth, cart_token, key, session) -> OrderSubmitted:  # type: ignore[no-untyped-def]
    cart = None
    if draft.lines is None:
        cart = await resolve_cart(session, auth, cart_token, ctx.market.code, create=False)
    result = await service.submit(
        session,
        draft,
        ctx,
        idempotency_key=key,
        user=auth.user if auth else None,
        cart=cart,
        client_ip=end_user_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    order = await session.get(Order, result.order.id)
    assert order is not None
    await session.refresh(order)
    out = await orders.order_out(session, order)
    if result.order_token:
        response.headers["X-Order-Token"] = result.order_token
    if result.replayed:
        response.headers["Idempotent-Replayed"] = "true"
    response.headers["Cache-Control"] = "no-store"
    return OrderSubmitted(**out.model_dump(), order_token=result.order_token)


_SUBMIT_RESPONSES = {
    400: {"description": "Нет или некорректный Idempotency-Key"},
    409: {"description": "cart_changed — изменились остатки/цены; details = актуальная CartValidation"},
    422: {"description": "validation_failed — fieldErrors с кодами полей"},
    429: {"description": "rate_limited"},
}


@public_router.post(
    "/orders",
    response_model=OrderSubmitted,
    status_code=status.HTTP_201_CREATED,
    summary="Гостевое оформление заказа (без регистрации)",
    responses=_SUBMIT_RESPONSES,
)
async def guest_submit(
    request: Request,
    response: Response,
    draft: CheckoutDraft,
    ctx: StoreContext = Depends(store_context),
    auth: AuthContext | None = Depends(optional_customer),
    cart_token: str | None = CartToken,
    idempotency_key: str | None = IdempotencyKey,
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("checkout_submit", 10, 60)),
):
    return await _submit(request, response, draft, ctx, auth, cart_token, idempotency_key, session)


@customer_router.post(
    "/checkout/submit",
    response_model=OrderSubmitted,
    status_code=status.HTTP_201_CREATED,
    summary="Оформление заказа (покупатель или гостевая корзина)",
    responses=_SUBMIT_RESPONSES,
)
async def customer_submit(
    request: Request,
    response: Response,
    draft: CheckoutDraft,
    ctx: StoreContext = Depends(store_context),
    auth: AuthContext | None = Depends(optional_customer),
    cart_token: str | None = CartToken,
    idempotency_key: str | None = IdempotencyKey,
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("checkout_submit", 10, 60)),
):
    return await _submit(request, response, draft, ctx, auth, cart_token, idempotency_key, session)


# ── Guest order access (token) ───────────────────────────────────────────────


async def _guest_or_owner(session, order_id, token, auth, *, lock=False) -> Order:  # type: ignore[no-untyped-def]
    if auth is not None and not token:
        return await orders.get_for_customer(session, order_id, auth.user.id, lock=lock)
    return await orders.get_for_guest(session, order_id, token, lock=lock)


@public_router.get(
    "/orders/{order_id}", response_model=OrderOut, responses={404: {"description": "Нет заказа или доступа"}}
)
async def guest_order(
    order_id: uuid.UUID,
    response: Response,
    token: str | None = OrderToken,
    auth: AuthContext | None = Depends(optional_customer),
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("order_lookup", 60, 60)),
):
    response.headers["Cache-Control"] = "no-store"
    return await orders.order_out(session, await _guest_or_owner(session, order_id, token, auth))


@public_router.post(
    "/orders/{order_id}/payment", response_model=PaymentStartOut, summary="Начать / повторить онлайн-оплату"
)
async def guest_pay(
    order_id: uuid.UUID,
    token: str | None = OrderToken,
    auth: AuthContext | None = Depends(optional_customer),
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("payment_start", 10, 60)),
):
    order = await _guest_or_owner(session, order_id, token, auth, lock=True)
    payment = await payments.start_payment(session, order)
    await session.commit()
    return PaymentStartOut(redirect_url=payment.confirmation_url, status=payment.status)


@public_router.post("/orders/{order_id}/cancel", response_model=OrderOut)
async def guest_cancel(
    order_id: uuid.UUID,
    token: str | None = OrderToken,
    auth: AuthContext | None = Depends(optional_customer),
    session: AsyncSession = Depends(get_session),
):
    order = await _guest_or_owner(session, order_id, token, auth, lock=True)
    await _customer_cancel(session, order, auth)
    return await orders.order_out(session, order)


async def _customer_cancel(session: AsyncSession, order: Order, auth: AuthContext | None) -> None:
    from app.core.errors import ConflictError

    if order.status not in CUSTOMER_CANCELLABLE:
        raise ConflictError(
            "Заказ уже нельзя отменить самостоятельно — обратитесь в поддержку", code="cancel_not_allowed"
        )
    actor = Actor(user_id=auth.user.id if auth else None, email=None)
    await orders.transition(
        session, order, OrderStatus.cancelled, actor=actor, actor_type=ActorType.customer, comment="Отменён покупателем"
    )
    await session.commit()


# ── Customer orders ──────────────────────────────────────────────────────────


@customer_router.get("/orders", response_model=Page[OrderSummaryOut])
async def my_orders(
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    auth: AuthContext = Depends(current_customer),
    session: AsyncSession = Depends(get_session),
):
    stmt = select(Order).where(Order.user_id == auth.user.id).order_by(Order.created_at.desc())
    items, total = await paginate(session, stmt, page, page_size)
    return Page(items=[orders.summary_out(o) for o in items], page=page, page_size=page_size, total=total)


@customer_router.get("/orders/{order_id}", response_model=OrderOut)
async def my_order(
    order_id: uuid.UUID, auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)
):
    return await orders.order_out(session, await orders.get_for_customer(session, order_id, auth.user.id))


@customer_router.post("/orders/{order_id}/cancel", response_model=OrderOut)
async def cancel_my_order(
    order_id: uuid.UUID, auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)
):
    order = await orders.get_for_customer(session, order_id, auth.user.id, lock=True)
    await _customer_cancel(session, order, auth)
    return await orders.order_out(session, order)


@customer_router.post("/orders/{order_id}/payment", response_model=PaymentStartOut)
async def pay_my_order(
    order_id: uuid.UUID,
    auth: AuthContext = Depends(current_customer),
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("payment_start", 10, 60)),
):
    order = await orders.get_for_customer(session, order_id, auth.user.id, lock=True)
    payment = await payments.start_payment(session, order)
    await session.commit()
    return PaymentStartOut(redirect_url=payment.confirmation_url, status=payment.status)
