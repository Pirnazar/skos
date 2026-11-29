"""Checkout: draft validation, preview (no side effects) and order submission.

Submission is one database transaction: idempotency record + order snapshot + stock reservation + promo
redemption + consents + outbox notification. Either everything is committed or nothing is.
The online payment session is created right after the commit (no external HTTP call while stock rows
are locked); if that fails, the order remains payable via ``POST …/orders/{id}/payment``.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.context import StoreContext
from app.core.crypto import decrypt, encrypt, subject_key
from app.core.errors import AppError, ConflictError, ValidationFailed
from app.core.i18n import tr
from app.core.markets import normalize_phone
from app.core.security import generate_token, hash_token
from app.integrations.payments.base import to_decimal_string
from app.modules.admin.audit import Actor
from app.modules.cart import service as carts
from app.modules.cart.models import Cart
from app.modules.cart.presenters import promo_out, validation_out
from app.modules.catalog.service import size_label
from app.modules.checkout.models import IdempotencyRecord
from app.modules.checkout.pricing import LineInput, Quote, price_lines
from app.modules.checkout.schemas import CheckoutDraft, PreviewOut, PreviewRequest
from app.modules.compliance.consents import record_consent
from app.modules.compliance.models import ConsentType, MerchantLegalProfile
from app.modules.content.models import StoreSetting
from app.modules.inventory import service as inventory
from app.modules.inventory.service import InsufficientStock, ReserveLine
from app.modules.notifications.service import enqueue_email
from app.modules.orders import service as orders
from app.modules.orders.models import ActorType, HistoryKind, Order, OrderItem, OrderStatus, PaymentStatus
from app.modules.payments import methods as payment_methods
from app.modules.payments import service as payments
from app.modules.payments.models import PaymentKind
from app.modules.promotions import service as promotions
from app.modules.shipping import service as shipping
from app.modules.users.models import User

logger = logging.getLogger("skos.checkout")
IDEMPOTENCY_KEY_RE = re.compile(r"^[A-Za-z0-9_-]{8,100}$")
IDEMPOTENCY_TTL = timedelta(hours=24)
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


@dataclass
class SubmitResult:
    order: Order
    order_token: str | None
    replayed: bool


def _money_or_none(amount: int | None, currency: str):  # type: ignore[no-untyped-def]
    from app.core.schemas import Money

    return None if amount is None else Money(amount=amount, currency=currency)


# ── Preview ──────────────────────────────────────────────────────────────────


async def preview(
    session: AsyncSession, request: PreviewRequest, ctx: StoreContext, *, lines: list[LineInput], user: User | None
) -> PreviewOut:
    quote = await price_lines(
        session,
        lines,
        ctx,
        promo_code=request.promo_code,
        customer_key=subject_key(user.email) if user else None,
        shipping_method_code=request.shipping_method_id,
        region=request.region,
    )
    return PreviewOut(
        cart=validation_out(quote, ctx),
        subtotal=_money_or_none(quote.subtotal, ctx.currency),
        discount=_money_or_none(quote.discount or None, ctx.currency),
        promo=promo_out(quote, ctx),
        shipping=_money_or_none(quote.shipping_amount, ctx.currency),
        shipping_is_final=quote.shipping_is_final,
        total=_money_or_none(quote.total, ctx.currency),
    )


# ── Draft validation (same rules and error codes as frontend/src/features/checkout/schema.ts) ──


def validate_draft(draft: CheckoutDraft, ctx: StoreContext, requires_address: bool) -> dict[str, str]:
    """Returns normalized values; raises ValidationFailed with contract field-error codes."""
    errors: dict[str, list[str]] = {}
    market = ctx.market

    def err(field: str, code: str) -> None:
        errors.setdefault(field, []).append(code)

    first, last = draft.contact.first_name.strip(), draft.contact.last_name.strip()
    if not first:
        err("firstName", "firstName")
    elif len(first) > 60:
        err("firstName", "nameTooLong")
    if not last:
        err("lastName", "lastName")
    elif len(last) > 60:
        err("lastName", "nameTooLong")
    phone = normalize_phone(draft.contact.phone, market)
    if phone is None:
        err("phone", "phone")
    email = draft.contact.email.strip()
    if not email:
        if market.email_required:
            err("email", "emailRequired")
    elif len(email) > 254 or not EMAIL_RE.match(email):
        err("email", "email")
    if draft.address.country and draft.address.country.upper() != market.code:
        err("country", "required")
    region = draft.address.region
    if region not in market.regions:
        err("region", "region")
    city, address_line, postal = (
        draft.address.city.strip(),
        draft.address.address_line.strip(),
        draft.address.postal_code.strip(),
    )
    if len(city) > 120:
        err("city", "nameTooLong")
    if len(address_line) > 250:
        err("addressLine", "nameTooLong")
    if len(postal) > 12:
        err("postalCode", "postalCode")
    if len(draft.comment.strip()) > 500:
        err("comment", "comment")
    if not draft.shipping_method_id:
        err("shippingMethodId", "shipping")
    if not draft.payment_method_id:
        err("paymentMethodId", "payment")
    if not draft.consents.personal_data:
        err("consentPersonalData", "consentPersonalData")
    if not draft.consents.terms:
        err("consentTerms", "consentTerms")
    if requires_address:
        if len(city) < 2:
            err("city", "city")
        if len(address_line) < 5:
            err("addressLine", "address")
        pattern = re.compile(market.postal_code_pattern) if market.postal_code_pattern else None
        if (market.postal_code_required and (not postal or (pattern and not pattern.match(postal)))) or (
            postal and pattern and not pattern.match(postal)
        ):
            err("postalCode", "postalCode")
    if errors:
        raise ValidationFailed("Ошибка валидации оформления заказа", field_errors=errors)
    return {
        "first_name": first,
        "last_name": last,
        "phone": phone or "",
        "email": email,
        "region": region,
        "city": city if requires_address else "",
        "address_line": address_line if requires_address else "",
        "postal_code": postal if requires_address else "",
        "comment": draft.comment.strip(),
    }


# ── Submit ───────────────────────────────────────────────────────────────────


def request_fingerprint(draft: CheckoutDraft, lines: list[LineInput], ctx: StoreContext, user: User | None) -> str:
    payload = {
        "draft": draft.model_dump(mode="json", exclude={"lines"}),
        "lines": sorted((line.variant_id, line.quantity) for line in lines),
        "market": ctx.market.code,
        "user": str(user.id) if user else None,
    }
    return hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


async def _guest_checkout_enabled(session: AsyncSession) -> bool:
    setting = await session.get(StoreSetting, "checkout")
    return bool((setting.value if setting else {}).get("guestCheckoutEnabled", True))


async def _next_number(session: AsyncSession) -> str:
    value = await session.scalar(text("SELECT nextval('order_number_seq')"))
    return f"SK-{int(value):06d}"


def _cart_changed(quote: Quote, ctx: StoreContext) -> ConflictError:
    return ConflictError(
        "Изменилось наличие или цены, проверьте корзину",
        code="cart_changed",
        details=validation_out(quote, ctx).model_dump(mode="json", by_alias=True),
    )


async def _replay(session: AsyncSession, resource_id: str | None, response_body: dict) -> SubmitResult:
    order = await session.get(Order, uuid.UUID(resource_id or ""))
    if order is None:
        raise ConflictError("Повторный запрос: заказ не найден", code="idempotency_conflict")
    token_enc = response_body.get("orderTokenEnc")
    return SubmitResult(order=order, order_token=decrypt(token_enc) if token_enc else None, replayed=True)


async def submit(
    session: AsyncSession,
    draft: CheckoutDraft,
    ctx: StoreContext,
    *,
    idempotency_key: str | None,
    user: User | None,
    cart: Cart | None,
    client_ip: str | None,
    user_agent: str | None,
) -> SubmitResult:
    if not idempotency_key:
        raise AppError("Заголовок Idempotency-Key обязателен", code="idempotency_key_required", status_code=400)
    if not IDEMPOTENCY_KEY_RE.match(idempotency_key):
        raise AppError("Некорректный Idempotency-Key", code="idempotency_key_invalid", status_code=400)
    if user is None and not await _guest_checkout_enabled(session):
        raise AppError("Оформление без регистрации отключено", code="guest_checkout_disabled", status_code=403)

    if draft.lines is not None:
        lines = [LineInput(line.variant_id, line.quantity) for line in draft.lines]
    elif cart is not None:
        lines = [LineInput(str(i.variant_id), i.quantity) for i in cart.items]
    else:
        lines = []
    if not lines:
        raise ValidationFailed("Корзина пуста", code="cart_empty", field_errors={"lines": ["required"]})

    scope = f"checkout:{user.id if user else 'guest'}"
    fingerprint = request_fingerprint(draft, lines, ctx, user)
    now = datetime.now(UTC)
    record_id = await session.scalar(
        insert(IdempotencyRecord)
        .values(
            id=uuid.uuid4(),
            scope=scope,
            key=idempotency_key,
            request_hash=fingerprint,
            response_status=0,
            response_body={},
            expires_at=now + IDEMPOTENCY_TTL,
        )
        .on_conflict_do_nothing(constraint="uq_idempotency_scope_key")
        .returning(IdempotencyRecord.id)
    )
    if record_id is None:
        # A request with this key was already committed (concurrent duplicates wait on the unique index).
        existing = await session.scalar(
            select(IdempotencyRecord).where(IdempotencyRecord.scope == scope, IdempotencyRecord.key == idempotency_key)
        )
        if existing is None:
            await session.rollback()
            raise ConflictError("Запрос с этим ключом обрабатывается", code="request_in_progress")
        same_request = existing.request_hash == fingerprint
        resource_id, response_body = existing.resource_id, dict(existing.response_body or {})
        await session.rollback()
        if not same_request:
            raise ValidationFailed("Idempotency-Key уже использован с другими данными", code="idempotency_key_reused")
        return await _replay(session, resource_id, response_body)

    # 1. Shipping & payment configuration
    method = (
        await shipping.get_method(session, ctx.market.code, draft.shipping_method_id)
        if draft.shipping_method_id
        else None
    )
    requires_address = method.requires_address if method else True
    values = validate_draft(draft, ctx, requires_address)
    field_errors: dict[str, list[str]] = {}
    if (
        method is None
        or not shipping.availability_of(method, ctx.locale)[0]
        or not shipping.region_allowed(method, values["region"])
    ):
        field_errors["shippingMethodId"] = ["shipping"]
    pay_method = await payment_methods.get_method(session, ctx.market.code, draft.payment_method_id)
    if (
        pay_method is None
        or not payment_methods.availability_of(pay_method, ctx.locale)[0]
        or (pay_method.shipping_method_codes and draft.shipping_method_id not in pay_method.shipping_method_codes)
    ):
        field_errors["paymentMethodId"] = ["payment"]
    pickup_point = None
    if method is not None and method.requires_pickup_point:
        points = {p.id: p for p in shipping.pickup_points(method, None)}
        pickup_point = points.get(draft.address.pickup_point_id or "")
        if pickup_point is None:
            field_errors["pickupPointId"] = ["required"]
    if field_errors:
        raise ValidationFailed("Ошибка валидации оформления заказа", field_errors=field_errors)
    assert method is not None and pay_method is not None

    # 2. Server-side pricing (client prices are never accepted).
    # Lock order is always promotion → inventory rows, so concurrent checkouts cannot deadlock
    # (the order row's FK to promotions would otherwise take a KEY SHARE lock first).
    if draft.promo_code:
        await promotions.find_promotion(session, draft.promo_code, lock=True)
    customer_key = subject_key(user.email if user else (values["email"] or values["phone"]))
    quote = await price_lines(
        session,
        lines,
        ctx,
        promo_code=draft.promo_code,
        customer_key=customer_key,
        shipping_method_code=method.code,
        region=values["region"],
    )
    if not quote.is_checkout_ready or quote.subtotal is None:
        raise _cart_changed(quote, ctx)
    if draft.promo_code and not (quote.promo and quote.promo.applied):
        status = quote.promo.status if quote.promo else "not_found"
        raise ValidationFailed(
            quote.promo.message if quote.promo else "Промокод не найден",
            code=f"promo_{status}",
            field_errors={"promoCode": [status]},
        )

    # 3. Order snapshot
    profile = await session.scalar(select(MerchantLegalProfile).where(MerchantLegalProfile.is_active.is_(True)))
    online = pay_method.kind == PaymentKind.online
    order = Order(
        number=await _next_number(session),
        user_id=user.id if user else None,
        market=ctx.market.code,
        currency=ctx.currency,
        locale=ctx.locale,
        status=OrderStatus.pending_payment if online else OrderStatus.pending_confirmation,
        payment_status=PaymentStatus.pending if online else PaymentStatus.awaiting_on_delivery,
        customer_first_name=values["first_name"],
        customer_last_name=values["last_name"],
        customer_email=values["email"],
        customer_phone=values["phone"],
        shipping_method_code=method.code,
        shipping_method_title=tr(method, "title", ctx.locale),
        shipping_provider=method.provider,
        shipping_address={
            "country": ctx.market.code,
            "region": values["region"],
            "regionName": ctx.market.region_name(values["region"], ctx.locale),
            "city": values["city"],
            "addressLine": values["address_line"],
            "postalCode": values["postal_code"],
            "pickupPointId": pickup_point.id if pickup_point else None,
            "pickupPointName": f"{pickup_point.name}, {pickup_point.address}" if pickup_point else None,
        },
        payment_method_code=pay_method.code,
        payment_method_title=tr(pay_method, "title", ctx.locale),
        payment_kind=pay_method.kind,
        payment_provider=pay_method.provider,
        subtotal_amount=quote.subtotal,
        discount_amount=quote.discount,
        shipping_amount=quote.shipping_amount,
        shipping_is_final=quote.shipping_is_final,
        total_amount=quote.total or 0,
        promotion_id=quote.promo.promotion.id
        if quote.promo and quote.promo.applied and quote.promo.promotion
        else None,
        promo_code=quote.promo.code if quote.promo and quote.promo.applied else None,
        comment=values["comment"],
        tax_details={
            "taxSystem": profile.tax_system if profile else None,
            "vatPayer": profile.vat_payer if profile else None,
            "sellerVerified": bool(profile and profile.is_verified),
            "shippingVatCode": profile.default_vat_code if profile else "none",
        },
        items=[],
    )
    order_token = None if user else generate_token(32)
    if order_token:
        order.access_token_hash = hash_token(order_token)
    for position, line in enumerate(quote.priced_lines):
        product, variant = line.product, line.variant
        assert product is not None and variant is not None and line.unit_price is not None
        images = sorted(product.images, key=lambda i: (not i.is_primary, i.sort_order))
        order.items.append(
            OrderItem(
                position=position,
                product_id=product.id,
                variant_id=variant.id,
                product_name=tr(product, "name", ctx.locale),
                product_slug=product.slug,
                product_sku=product.sku,
                sku=variant.sku,
                color_code=variant.color.code,
                color_name=tr(variant.color, "name", ctx.locale),
                size_code=variant.size.code,
                size_label=size_label(variant.size, ctx.locale),
                image_url=images[0].media.url if images else None,
                quantity=line.quantity,
                unit_price=line.unit_price,
                compare_at_price=line.compare_at,
                discount_amount=line.discount,
                line_total=(line.line_total or 0),
                vat_code=product.vat_code
                if product.vat_code != "none"
                else (profile.default_vat_code if profile else "none"),
                requires_marking=product.requires_marking,
            )
        )
    session.add(order)
    await session.flush()

    # 4. Stock reservation (row locks; all-or-nothing)
    settings = get_settings()
    expires_at = now + (
        timedelta(minutes=settings.reservation_ttl_minutes)
        if online
        else timedelta(hours=settings.offline_order_reservation_hours)
    )
    try:
        await inventory.reserve(
            session, order.id, [ReserveLine(i.variant_id, i.quantity, i.id) for i in order.items], expires_at
        )
    except InsufficientStock:
        await session.rollback()
        fresh = await price_lines(session, lines, ctx)
        raise _cart_changed(fresh, ctx) from None

    # 5. Promo redemption (row lock on the promotion → limits hold under concurrency)
    if order.promotion_id:
        await _redeem_promo(session, order, user, customer_key)

    # 6. Consents (evidence with document version, IP, user agent)
    subject = values["email"] or values["phone"]
    for consent_type, granted in (
        (ConsentType.personal_data, True),
        (ConsentType.terms, True),
    ):
        await record_consent(
            session,
            consent_type=consent_type,
            granted=granted,
            subject=subject,
            source="checkout",
            user_id=user.id if user else None,
            order_id=order.id,
            ip=client_ip,
            user_agent=user_agent,
        )
    if draft.consents.marketing:
        await record_consent(
            session,
            consent_type=ConsentType.marketing_email,
            granted=True,
            subject=subject,
            source="checkout",
            user_id=user.id if user else None,
            order_id=order.id,
            ip=client_ip,
            user_agent=user_agent,
        )

    # 7. History, notification, idempotency result, cart cleanup
    orders.add_history(
        session,
        order,
        kind=HistoryKind.status,
        from_status=None,
        to_status=order.status,
        actor=Actor(user_id=user.id if user else None, email=None),
        actor_type=ActorType.customer,
    )
    if order.customer_email:
        enqueue_email(
            session,
            to=order.customer_email,
            template="order_created",
            locale=order.locale,
            params={
                "number": order.number,
                "name": order.customer_first_name,
                "total": f"{to_decimal_string(order.total_amount)} {order.currency}",
                "link": orders.order_link(order),
            },
            order_id=order.id,
            user_id=order.user_id,
        )
    record = await session.get(IdempotencyRecord, record_id)
    assert record is not None
    record.response_status = 201
    record.resource_id = str(order.id)
    record.response_body = {"orderTokenEnc": encrypt(order_token)} if order_token else {}
    if cart is not None and draft.lines is None:
        carts.clear(cart)
    await session.commit()

    # 8. Online payment session (separate transaction, no stock locks held)
    if online:
        try:
            locked = await orders.lock_order(session, order.id)
            await payments.start_payment(session, locked)
            await session.commit()
        except AppError:
            await session.rollback()
            logger.warning("payment_start_failed_after_order", extra={"order_id": str(order.id)})
    return SubmitResult(order=order, order_token=order_token, replayed=False)


async def _redeem_promo(session: AsyncSession, order: Order, user: User | None, customer_key: str) -> None:
    assert order.promotion_id is not None
    await promotions.redeem(
        session,
        promotion_id=order.promotion_id,
        order_id=order.id,
        user_id=user.id if user else None,
        customer_key=customer_key,
        discount=order.discount_amount,
    )
