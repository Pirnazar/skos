"""Order lifecycle: access control, presentation, transitions with their side effects."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import ConflictError, NotFoundError
from app.core.schemas import Money
from app.core.security import constant_time_equals, hash_token
from app.modules.admin.audit import SYSTEM_ACTOR, Actor
from app.modules.compliance.models import MarkingCode, MarkingCodeStatus
from app.modules.inventory import service as inventory
from app.modules.inventory.service import ReserveLine
from app.modules.notifications.service import enqueue_email
from app.modules.notifications.templates import ORDER_STATUS_LABELS
from app.modules.orders.models import (
    ActorType,
    FulfillmentStatus,
    HistoryKind,
    Order,
    OrderStatus,
    OrderStatusHistory,
    PaymentStatus,
)
from app.modules.orders.schemas import (
    OrderItemOut,
    OrderOut,
    OrderSummaryOut,
    PaymentInfoOut,
    RecipientOut,
    ShipmentOut,
    StatusEventOut,
)
from app.modules.orders.state import (
    CUSTOMER_CANCELLABLE,
    SYSTEM_ONLY_TARGETS,
    can_transition,
    public_status,
)
from app.modules.payments.models import Payment, PaymentKind, ReceiptType, TransactionStatus
from app.modules.promotions import service as promotions
from app.modules.shipping.models import Shipment, ShipmentStatus

NOTIFY_ON = {OrderStatus.shipped, OrderStatus.delivered, OrderStatus.processing}


def _now() -> datetime:
    return datetime.now(UTC)


def order_link(order: Order) -> str:
    return f"{get_settings().public_site_url}/{order.locale}/account/orders/{order.id}"


# ── Access ───────────────────────────────────────────────────────────────────


async def get_for_customer(
    session: AsyncSession, order_id: uuid.UUID, user_id: uuid.UUID, *, lock: bool = False
) -> Order:
    """IDOR protection: someone else's order is indistinguishable from a missing one (404)."""
    stmt = select(Order).where(Order.id == order_id, Order.user_id == user_id)
    if lock:
        stmt = stmt.with_for_update()
    order = await session.scalar(stmt)
    if order is None:
        raise NotFoundError("Заказ не найден")
    return order


async def get_for_guest(session: AsyncSession, order_id: uuid.UUID, token: str | None, *, lock: bool = False) -> Order:
    stmt = select(Order).where(Order.id == order_id)
    if lock:
        stmt = stmt.with_for_update()
    order = await session.scalar(stmt)
    if (
        order is None
        or not token
        or not order.access_token_hash
        or not constant_time_equals(order.access_token_hash, hash_token(token))
    ):
        raise NotFoundError("Заказ не найден")
    return order


async def lock_order(session: AsyncSession, order_id: uuid.UUID) -> Order:
    order = await session.scalar(select(Order).where(Order.id == order_id).with_for_update())
    if order is None:
        raise NotFoundError("Заказ не найден")
    return order


# ── Presentation ─────────────────────────────────────────────────────────────


def address_summary(order: Order) -> str:
    a = order.shipping_address or {}
    if a.get("pickupPointName"):
        return f"{order.shipping_method_title} · {a.get('pickupPointName')}"
    parts = [a.get("postalCode"), a.get("regionName") or a.get("region"), a.get("city"), a.get("addressLine")]
    summary = ", ".join(p for p in parts if p)
    return summary or f"{order.shipping_method_title} · {a.get('regionName') or a.get('region') or ''}".strip(" ·")


async def order_out(session: AsyncSession, order: Order, *, with_history: bool = True) -> OrderOut:
    cur = order.currency
    payment = await session.scalar(
        select(Payment).where(Payment.order_id == order.id).order_by(Payment.created_at.desc()).limit(1)
    )
    shipments = (
        await session.scalars(select(Shipment).where(Shipment.order_id == order.id).order_by(Shipment.created_at))
    ).all()
    history = []
    if with_history:
        history = (
            await session.scalars(
                select(OrderStatusHistory)
                .where(OrderStatusHistory.order_id == order.id, OrderStatusHistory.kind == HistoryKind.status)
                .order_by(OrderStatusHistory.created_at)
            )
        ).all()
    online_pending = (
        order.payment_kind == PaymentKind.online
        and order.status == OrderStatus.pending_payment
        and order.payment_status == PaymentStatus.pending
    )
    redirect = payment.confirmation_url if payment and payment.status == TransactionStatus.pending else None
    within_return_window = bool(
        order.delivered_at and _now() - order.delivered_at <= timedelta(days=get_settings().return_window_days)
    )
    return OrderOut(
        id=str(order.id),
        number=order.number,
        status=public_status(order.status),  # type: ignore[arg-type]
        lifecycle_status=order.status,
        payment_status=order.payment_status,
        fulfillment_status=order.fulfillment_status,
        is_demo=order.is_demo,
        market=order.market,
        created_at=order.created_at,
        items=[
            OrderItemOut(
                variant_id=str(i.variant_id) if i.variant_id else "",
                product_id=str(i.product_id) if i.product_id else "",
                slug=i.product_slug,
                name=i.product_name,
                sku=i.sku,
                color_name=i.color_name,
                size_label=i.size_label,
                quantity=i.quantity,
                unit_price=Money(amount=i.unit_price, currency=cur),
                discount=Money(amount=i.discount_amount, currency=cur) if i.discount_amount else None,
                line_total=Money(amount=i.unit_price * i.quantity, currency=cur),
                image_url=i.image_url,
            )
            for i in order.items
        ],
        subtotal=Money(amount=order.subtotal_amount, currency=cur),
        discount=Money(amount=order.discount_amount, currency=cur) if order.discount_amount else None,
        promo_code=order.promo_code,
        shipping=Money(amount=order.shipping_amount, currency=cur) if order.shipping_amount is not None else None,
        shipping_is_final=order.shipping_is_final,
        total=Money(amount=order.total_amount, currency=cur),
        shipping_method_title=order.shipping_method_title,
        payment_method_title=order.payment_method_title,
        recipient=RecipientOut(
            name=order.customer_name,
            phone=order.customer_phone,
            email=order.customer_email,
            address_summary=address_summary(order),
        ),
        comment=order.comment,
        payment=PaymentInfoOut(
            kind=order.payment_kind, status=order.payment_status, required=online_pending, redirect_url=redirect
        ),
        shipments=[
            ShipmentOut(
                status=s.status,
                carrier_name=s.carrier_name,
                tracking_number=s.tracking_number,
                tracking_url=s.tracking_url,
                shipped_at=s.shipped_at,
                delivered_at=s.delivered_at,
            )
            for s in shipments
        ],
        history=[StatusEventOut(status=h.to_status, at=h.created_at) for h in history],
        can_cancel=order.status in CUSTOMER_CANCELLABLE,
        can_request_return=order.status in (OrderStatus.delivered, OrderStatus.completed) and within_return_window,
    )


def summary_out(order: Order) -> OrderSummaryOut:
    return OrderSummaryOut(
        id=str(order.id),
        number=order.number,
        status=public_status(order.status),  # type: ignore[arg-type]
        lifecycle_status=order.status,
        payment_status=order.payment_status,
        created_at=order.created_at,
        total=Money(amount=order.total_amount, currency=order.currency),
        item_count=sum(i.quantity for i in order.items),
    )


# ── History & notifications ──────────────────────────────────────────────────


def add_history(
    session: AsyncSession,
    order: Order,
    *,
    kind: HistoryKind,
    from_status: str | None,
    to_status: str,
    actor: Actor,
    actor_type: ActorType,
    comment: str = "",
) -> None:
    session.add(
        OrderStatusHistory(
            order_id=order.id,
            kind=kind,
            from_status=from_status,
            to_status=to_status,
            actor_type=actor_type,
            actor_user_id=actor.user_id,
            comment=comment[:500],
        )
    )


def set_payment_status(
    session: AsyncSession, order: Order, status: PaymentStatus, actor: Actor, actor_type: ActorType
) -> None:
    if order.payment_status == status:
        return
    add_history(
        session,
        order,
        kind=HistoryKind.payment,
        from_status=order.payment_status,
        to_status=status,
        actor=actor,
        actor_type=actor_type,
    )
    order.payment_status = status


def set_fulfillment_status(
    session: AsyncSession, order: Order, status: FulfillmentStatus, actor: Actor, actor_type: ActorType
) -> None:
    if order.fulfillment_status == status:
        return
    add_history(
        session,
        order,
        kind=HistoryKind.fulfillment,
        from_status=order.fulfillment_status,
        to_status=status,
        actor=actor,
        actor_type=actor_type,
    )
    order.fulfillment_status = status


def notify_status(session: AsyncSession, order: Order, template: str = "order_status", extra: str = "") -> None:
    if not order.customer_email:
        return
    labels = ORDER_STATUS_LABELS.get(order.status, {})
    enqueue_email(
        session,
        to=order.customer_email,
        template=template,
        locale=order.locale,
        params={
            "number": order.number,
            "name": order.customer_first_name,
            "status": labels.get(order.locale) or labels.get("ru") or order.status,
            "extra": extra,
            "link": order_link(order),
        },
        order_id=order.id,
        user_id=order.user_id,
    )


# ── Transitions ──────────────────────────────────────────────────────────────


async def _check_marking(session: AsyncSession, order: Order) -> None:
    if not get_settings().marking_enforcement:
        return
    marked = [i for i in order.items if i.requires_marking]
    if not marked:
        return
    rows = (
        await session.execute(
            select(MarkingCode.order_item_id).where(
                MarkingCode.order_item_id.in_([i.id for i in marked]),
                MarkingCode.status == MarkingCodeStatus.reserved,
            )
        )
    ).all()
    assigned: dict[uuid.UUID, int] = {}
    for (item_id,) in rows:
        assigned[item_id] = assigned.get(item_id, 0) + 1
    missing = {i.sku: i.quantity - assigned.get(i.id, 0) for i in marked if assigned.get(i.id, 0) < i.quantity}
    if missing:
        raise ConflictError(
            "Для маркируемых товаров не привязаны коды маркировки",
            code="marking_codes_required",
            details={"missing": missing},
        )


async def _set_marking_status(
    session: AsyncSession, order: Order, from_status: str, to_status: str, *, unlink: bool = False
) -> None:
    codes = (
        await session.scalars(
            select(MarkingCode)
            .where(MarkingCode.order_item_id.in_([i.id for i in order.items]), MarkingCode.status == from_status)
            .with_for_update()
        )
    ).all()
    for code in codes:
        code.status = to_status
        code.history = [*code.history, {"status": to_status, "at": _now().isoformat(), "orderId": str(order.id)}]
        if unlink:
            code.order_item_id = None


async def transition(
    session: AsyncSession,
    order: Order,
    target: OrderStatus,
    *,
    actor: Actor,
    actor_type: ActorType,
    comment: str = "",
    allow_system_only: bool = False,
) -> Order:
    """Applies a transition and all its side effects. The caller must hold a row lock on the order."""
    if target in SYSTEM_ONLY_TARGETS and not allow_system_only:
        raise ConflictError(f"Статус «{target}» устанавливается только системой", code="system_only_transition")
    if not can_transition(order.status, target):
        raise ConflictError(
            f"Переход {order.status} → {target} запрещён",
            code="invalid_transition",
            details={"from": order.status, "to": target},
        )
    previous = order.status
    now = _now()

    if target == OrderStatus.processing and previous == OrderStatus.pending_confirmation:
        await inventory.set_reservation_expiry(session, order.id, None)
    elif target == OrderStatus.packed:
        set_fulfillment_status(session, order, FulfillmentStatus.packed, actor, actor_type)
    elif target == OrderStatus.shipped:
        await _check_marking(session, order)
        await inventory.consume_order(session, order.id, actor.user_id)
        await _set_marking_status(session, order, MarkingCodeStatus.reserved, MarkingCodeStatus.sold)
        await _settlement_receipt(session, order)
        order.shipped_at = now
        set_fulfillment_status(session, order, FulfillmentStatus.shipped, actor, actor_type)
        for shipment in (await session.scalars(select(Shipment).where(Shipment.order_id == order.id))).all():
            if shipment.status in (ShipmentStatus.pending, ShipmentStatus.created):
                shipment.status = ShipmentStatus.in_transit
                shipment.shipped_at = shipment.shipped_at or now
    elif target == OrderStatus.delivered:
        order.delivered_at = now
        set_fulfillment_status(session, order, FulfillmentStatus.delivered, actor, actor_type)
        for shipment in (await session.scalars(select(Shipment).where(Shipment.order_id == order.id))).all():
            if shipment.status != ShipmentStatus.cancelled:
                shipment.status = ShipmentStatus.delivered
                shipment.delivered_at = shipment.delivered_at or now
    elif target == OrderStatus.completed:
        order.completed_at = now
    elif target == OrderStatus.cancelled:
        await _cancel_effects(session, order, actor, actor_type, comment)
        order.cancelled_at = now
        order.cancel_reason = comment[:300] or None

    order.status = target
    add_history(
        session,
        order,
        kind=HistoryKind.status,
        from_status=previous,
        to_status=target,
        actor=actor,
        actor_type=actor_type,
        comment=comment,
    )
    if target == OrderStatus.cancelled:
        notify_status(session, order, "order_cancelled", extra=comment)
    elif target in NOTIFY_ON:
        notify_status(session, order)
    return order


async def _settlement_receipt(session: AsyncSession, order: Order) -> None:
    """At hand-over of prepaid goods: «полный расчёт» receipt with marking codes (54-ФЗ)."""
    from app.modules.payments import fiscal

    if order.payment_kind != PaymentKind.online or order.payment_status not in (
        PaymentStatus.paid,
        PaymentStatus.partially_refunded,
    ):
        return
    codes = await fiscal.marking_codes_by_item(session, order)
    receipt = fiscal.build_receipt(order, payment_mode="full_payment", marking_codes=codes)
    fiscal.record(session, order, receipt, type_=ReceiptType.income, provider=order.payment_provider)


async def _cancel_effects(
    session: AsyncSession, order: Order, actor: Actor, actor_type: ActorType, reason: str
) -> None:
    from app.modules.payments import service as payments

    await inventory.release_order(session, order.id, actor_user_id=actor.user_id)
    await promotions.cancel_redemption(session, order.id)
    await _set_marking_status(session, order, MarkingCodeStatus.reserved, MarkingCodeStatus.received, unlink=True)
    set_fulfillment_status(session, order, FulfillmentStatus.cancelled, actor, actor_type)
    if order.payment_status in (PaymentStatus.paid, PaymentStatus.partially_refunded):
        refundable = order.paid_amount - order.refunded_amount
        if refundable > 0:
            await payments.refund_order(
                session,
                order,
                amount=refundable,
                reason=reason or "Отмена заказа",
                actor=actor,
                idempotency_key=f"cancel-{order.id}",
            )
    elif order.payment_status in (PaymentStatus.pending, PaymentStatus.awaiting_on_delivery):
        await payments.cancel_pending_payment(session, order)
        set_payment_status(session, order, PaymentStatus.cancelled, actor, actor_type)


async def mark_paid(session: AsyncSession, order: Order, payment: Payment) -> None:
    """Called only after the payment was verified with the provider (webhook + API re-fetch)."""
    if order.payment_status in (PaymentStatus.paid, PaymentStatus.partially_refunded, PaymentStatus.refunded):
        return  # idempotent
    order.paid_amount = payment.amount
    order.paid_at = _now()
    set_payment_status(session, order, PaymentStatus.paid, SYSTEM_ACTOR, ActorType.provider)
    if order.status == OrderStatus.pending_payment:
        await inventory.set_reservation_expiry(session, order.id, None)
        await transition(
            session, order, OrderStatus.paid, actor=SYSTEM_ACTOR, actor_type=ActorType.provider, allow_system_only=True
        )
        notify_status(session, order, "order_paid")
    elif order.status == OrderStatus.cancelled:
        # Payment arrived after the reservation expired: try to revive the order without overselling.
        lines = [ReserveLine(i.variant_id, i.quantity, i.id) for i in order.items if i.variant_id]
        if lines and await inventory.try_rereserve(session, order.id, lines):
            order.status = OrderStatus.pending_payment
            add_history(
                session,
                order,
                kind=HistoryKind.status,
                from_status=OrderStatus.cancelled,
                to_status=OrderStatus.pending_payment,
                actor=SYSTEM_ACTOR,
                actor_type=ActorType.system,
                comment="late_payment_revived",
            )
            await transition(
                session,
                order,
                OrderStatus.paid,
                actor=SYSTEM_ACTOR,
                actor_type=ActorType.provider,
                allow_system_only=True,
            )
            order.cancelled_at = None
            order.cancel_reason = None
            notify_status(session, order, "order_paid")
        else:
            order.requires_attention = True
            order.attention_reason = "Оплата получена после отмены заказа, товара нет в наличии — требуется возврат"
    else:
        order.requires_attention = True
        order.attention_reason = f"Неожиданная оплата в статусе {order.status}"


async def expire_unpaid(session: AsyncSession, now: datetime | None = None, batch: int = 100) -> int:
    """Cancels orders whose reservation expired (unpaid online orders / unconfirmed offline orders)."""
    from app.modules.inventory.models import InventoryReservation, ReservationStatus
    from app.modules.payments import service as payments

    now = now or _now()
    order_ids = (
        await session.scalars(
            select(InventoryReservation.order_id)
            .where(
                InventoryReservation.status == ReservationStatus.active,
                InventoryReservation.expires_at.is_not(None),
                InventoryReservation.expires_at <= now,
            )
            .distinct()
            .limit(batch)
        )
    ).all()
    expired = 0
    for order_id in order_ids:
        order = await session.scalar(select(Order).where(Order.id == order_id).with_for_update(skip_locked=True))
        if order is None or order.status not in (OrderStatus.pending_payment, OrderStatus.pending_confirmation):
            continue
        # Ask the provider first: a payment may have succeeded while the webhook is still in flight.
        if order.status == OrderStatus.pending_payment and await payments.refresh_from_provider(session, order):
            continue
        await inventory.release_order(session, order.id, expired=True)
        await transition(
            session,
            order,
            OrderStatus.cancelled,
            actor=SYSTEM_ACTOR,
            actor_type=ActorType.system,
            comment="Истёк срок резерва / оплаты",
        )
        expired += 1
    await session.commit()
    return expired
