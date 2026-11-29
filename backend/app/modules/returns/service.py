"""Returns workflow: requested → approved | rejected → received → refunded.

Money is returned only after the goods are received and inspected, through the payment provider, with an
idempotency key per return — a repeated request never refunds twice.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import ConflictError, NotFoundError, ValidationFailed
from app.core.schemas import Money
from app.modules.admin.audit import Actor
from app.modules.admin.audit import record as audit
from app.modules.compliance.models import MarkingCode, MarkingCodeStatus
from app.modules.content.models import StoreSetting
from app.modules.inventory import service as inventory
from app.modules.notifications.service import enqueue_email
from app.modules.orders import service as orders
from app.modules.orders.models import ActorType, FulfillmentStatus, Order, OrderStatus
from app.modules.payments import service as payments
from app.modules.returns.models import ItemCondition, Return, ReturnItem, ReturnStatus
from app.modules.returns.schemas import ReturnCreate, ReturnItemOut, ReturnOut

OPEN_STATUSES = (ReturnStatus.requested, ReturnStatus.approved, ReturnStatus.received)
STATUS_LABELS = {
    "requested": "заявка принята",
    "approved": "одобрена",
    "rejected": "отклонена",
    "received": "товар получен",
    "refunded": "деньги возвращены",
    "cancelled": "отменена",
}


def _now() -> datetime:
    return datetime.now(UTC)


async def window_days(session: AsyncSession) -> int:
    setting = await session.get(StoreSetting, "returns_policy")
    if setting and "windowDays" in setting.value:
        return int(setting.value["windowDays"])
    return get_settings().return_window_days


def return_out(ret: Return, order: Order) -> ReturnOut:
    items_by_id = {i.id: i for i in order.items}
    return ReturnOut(
        id=str(ret.id),
        number=ret.number,
        order_id=str(order.id),
        order_number=order.number,
        status=ret.status,
        reason=ret.reason,
        customer_comment=ret.customer_comment,
        decision_comment=ret.decision_comment,
        items=[
            ReturnItemOut(
                id=str(ri.id),
                order_item_id=str(ri.order_item_id),
                name=items_by_id[ri.order_item_id].product_name if ri.order_item_id in items_by_id else "",
                sku=items_by_id[ri.order_item_id].sku if ri.order_item_id in items_by_id else "",
                quantity=ri.quantity,
                reason=ri.reason,
                condition=ri.condition,
                restocked=ri.restocked,
            )
            for ri in ret.items
        ],
        refund_amount=Money(amount=ret.refund_amount, currency=order.currency)
        if ret.refund_amount is not None
        else None,
        created_at=ret.created_at,
        decided_at=ret.decided_at,
        received_at=ret.received_at,
        refunded_at=ret.refunded_at,
    )


async def _open_quantities(session: AsyncSession, order_id: uuid.UUID) -> dict[uuid.UUID, int]:
    rows = (
        await session.execute(
            select(ReturnItem.order_item_id, ReturnItem.quantity)
            .join(Return, Return.id == ReturnItem.return_id)
            .where(Return.order_id == order_id, Return.status.in_(OPEN_STATUSES))
        )
    ).all()
    out: dict[uuid.UUID, int] = {}
    for item_id, qty in rows:
        out[item_id] = out.get(item_id, 0) + qty
    return out


def _notify(session: AsyncSession, ret: Return, order: Order, extra: str = "") -> None:
    if order.customer_email:
        enqueue_email(
            session,
            to=order.customer_email,
            template="return_status",
            locale=order.locale,
            params={"number": ret.number, "status": STATUS_LABELS.get(ret.status, ret.status), "extra": extra},
            order_id=order.id,
            user_id=order.user_id,
        )


async def create_return(
    session: AsyncSession,
    order: Order,
    body: ReturnCreate,
    *,
    actor: Actor,
    actor_type: ActorType,
    enforce_window: bool = True,
) -> Return:
    if order.status not in (OrderStatus.delivered, OrderStatus.completed, OrderStatus.return_requested):
        raise ConflictError("Возврат возможен только для полученного заказа", code="return_not_allowed")
    if enforce_window:
        days = await window_days(session)
        if not order.delivered_at or _now() - order.delivered_at > timedelta(days=days):
            raise ConflictError(f"Срок подачи заявки на возврат ({days} дн.) истёк", code="return_window_expired")
    items_by_id = {str(i.id): i for i in order.items}
    open_qty = await _open_quantities(session, order.id)
    ret_items = []
    errors: dict[str, list[str]] = {}
    for index, line in enumerate(body.items):
        item = items_by_id.get(line.order_item_id)
        if item is None:
            errors[f"items.{index}.orderItemId"] = ["not_found"]
            continue
        returnable = item.quantity - item.returned_quantity - open_qty.get(item.id, 0)
        if line.quantity > returnable:
            errors[f"items.{index}.quantity"] = ["exceeds_returnable"]
            continue
        ret_items.append(ReturnItem(order_item_id=item.id, quantity=line.quantity, reason=line.reason or body.reason))
    if errors:
        raise ValidationFailed("Некорректные позиции возврата", field_errors=errors)
    number = await session.scalar(text("SELECT nextval('return_number_seq')"))
    ret = Return(
        number=f"RT-{int(number):06d}",
        order_id=order.id,
        user_id=order.user_id,
        reason=body.reason,
        customer_comment=body.comment.strip(),
        items=ret_items,
    )
    session.add(ret)
    if order.status != OrderStatus.return_requested:
        await orders.transition(
            session,
            order,
            OrderStatus.return_requested,
            actor=actor,
            actor_type=actor_type,
            comment=f"Заявка на возврат {ret.number}",
            allow_system_only=True,
        )
    await session.flush()
    _notify(session, ret, order)
    return ret


async def lock_return(session: AsyncSession, return_id: uuid.UUID) -> tuple[Return, Order]:
    ret = await session.scalar(select(Return).where(Return.id == return_id).with_for_update())
    if ret is None:
        raise NotFoundError("Возврат не найден")
    order = await orders.lock_order(session, ret.order_id)
    return ret, order


def _require(ret: Return, *allowed: ReturnStatus) -> None:
    if ret.status not in allowed:
        raise ConflictError(
            f"Действие недоступно в статусе «{ret.status}»", code="invalid_return_state", details={"status": ret.status}
        )


async def _close_order_if_no_open(session: AsyncSession, order: Order, actor: Actor) -> None:
    if await _open_quantities(session, order.id):
        return
    fully_returned = all(i.returned_quantity >= i.quantity for i in order.items)
    any_returned = any(i.returned_quantity > 0 for i in order.items)
    if order.status == OrderStatus.return_requested:
        target = OrderStatus.returned if fully_returned else OrderStatus.completed
        await orders.transition(session, order, target, actor=actor, actor_type=ActorType.admin, allow_system_only=True)
    if fully_returned:
        orders.set_fulfillment_status(session, order, FulfillmentStatus.returned, actor, ActorType.admin)
    elif any_returned:
        orders.set_fulfillment_status(session, order, FulfillmentStatus.partially_returned, actor, ActorType.admin)


async def approve(session: AsyncSession, ret: Return, order: Order, actor: Actor, comment: str) -> None:
    _require(ret, ReturnStatus.requested)
    ret.status, ret.decided_by, ret.decided_at, ret.decision_comment = (
        ReturnStatus.approved,
        actor.user_id,
        _now(),
        comment,
    )
    await audit(session, actor, "return.approve", entity_type="return", entity_id=ret.id, changes={"comment": comment})
    _notify(session, ret, order, comment)


async def reject(session: AsyncSession, ret: Return, order: Order, actor: Actor, comment: str) -> None:
    _require(ret, ReturnStatus.requested, ReturnStatus.approved)
    if not comment:
        raise ValidationFailed("Укажите причину отказа", field_errors={"comment": ["required"]})
    ret.status, ret.decided_by, ret.decided_at, ret.decision_comment = (
        ReturnStatus.rejected,
        actor.user_id,
        _now(),
        comment,
    )
    await session.flush()
    await _close_order_if_no_open(session, order, actor)
    await audit(session, actor, "return.reject", entity_type="return", entity_id=ret.id, changes={"comment": comment})
    _notify(session, ret, order, comment)


async def cancel_by_customer(session: AsyncSession, ret: Return, order: Order, actor: Actor) -> None:
    _require(ret, ReturnStatus.requested)
    ret.status = ReturnStatus.cancelled
    await session.flush()
    await _close_order_if_no_open(session, order, actor)


async def receive(
    session: AsyncSession, ret: Return, order: Order, actor: Actor, conditions: dict[str, str], comment: str
) -> None:
    _require(ret, ReturnStatus.approved)
    items = {str(i.id): i for i in ret.items}
    if set(conditions) != set(items):
        raise ValidationFailed("Укажите состояние каждой позиции возврата", field_errors={"items": ["all_required"]})
    order_items = {i.id: i for i in order.items}
    for item_id, condition in conditions.items():
        ri = items[item_id]
        ri.condition = condition
        oi = order_items[ri.order_item_id]
        oi.returned_quantity += ri.quantity
        if condition == ItemCondition.resellable and oi.variant_id:
            await inventory.restock_return(
                session, variant_id=oi.variant_id, quantity=ri.quantity, return_id=ret.id, actor_user_id=actor.user_id
            )
            ri.restocked = True
        codes = (
            await session.scalars(
                select(MarkingCode)
                .where(MarkingCode.order_item_id == oi.id, MarkingCode.status == MarkingCodeStatus.sold)
                .limit(ri.quantity)
                .with_for_update()
            )
        ).all()
        for code in codes:
            code.status = (
                MarkingCodeStatus.returned if condition == ItemCondition.resellable else MarkingCodeStatus.written_off
            )
            code.history = [*code.history, {"status": code.status, "at": _now().isoformat(), "returnId": str(ret.id)}]
    ret.status, ret.received_at = ReturnStatus.received, _now()
    if comment:
        ret.decision_comment = comment
    await audit(
        session, actor, "return.receive", entity_type="return", entity_id=ret.id, changes={"conditions": conditions}
    )
    _notify(session, ret, order)


def refund_amount_for(ret: Return, order: Order, refund_shipping: bool) -> int:
    items = {i.id: i for i in order.items}
    amount = 0
    for ri in ret.items:
        oi = items[ri.order_item_id]
        # Pro-rata share of the paid line total (discount included), exact for the full quantity.
        amount += oi.line_total if ri.quantity == oi.quantity else oi.line_total * ri.quantity // oi.quantity
    if refund_shipping and order.shipping_amount:
        amount += order.shipping_amount
    return amount


async def refund(
    session: AsyncSession, ret: Return, order: Order, actor: Actor, refund_shipping: bool, comment: str
) -> None:
    if ret.status == ReturnStatus.refunded:
        return  # idempotent: a duplicate request does not refund again
    _require(ret, ReturnStatus.received)
    amount = refund_amount_for(ret, order, refund_shipping)
    items = {i.id: i for i in order.items}
    receipt_items = [(items[ri.order_item_id], ri.quantity) for ri in ret.items]
    refund_row = await payments.refund_order(
        session,
        order,
        amount=amount,
        reason=comment or f"Возврат {ret.number}",
        actor=actor,
        idempotency_key=f"return-{ret.id}",
        return_id=ret.id,
        receipt_items=receipt_items,
    )
    ret.refund_amount, ret.refund_id, ret.refund_shipping = amount, refund_row.id, refund_shipping
    if refund_row.status == "succeeded":
        ret.status, ret.refunded_at = ReturnStatus.refunded, _now()
        await session.flush()
        await _close_order_if_no_open(session, order, actor)
        _notify(session, ret, order)
    await audit(
        session,
        actor,
        "return.refund",
        entity_type="return",
        entity_id=ret.id,
        changes={"amount": amount, "refundStatus": refund_row.status},
    )
