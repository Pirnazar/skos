import csv
import io
import uuid
from datetime import date, datetime, time, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Header, Query, Response, status
from pydantic import Field
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, ConflictError, NotFoundError, ValidationFailed
from app.core.markets import normalize_any_phone
from app.core.schemas import CamelModel, Money, Page
from app.db.session import get_session
from app.db.utils import escape_like, paginate
from app.modules.admin.audit import Actor, record
from app.modules.auth.deps import require
from app.modules.auth.permissions import P
from app.modules.compliance.models import MarkingCode, MarkingCodeStatus
from app.modules.inventory.models import InventoryReservation
from app.modules.orders import service as orders
from app.modules.orders.models import ActorType, Order, OrderNote, OrderStatus, OrderStatusHistory
from app.modules.orders.schemas import OrderOut
from app.modules.orders.state import SYSTEM_ONLY_TARGETS, TRANSITIONS
from app.modules.payments import service as payments
from app.modules.payments.models import FiscalReceipt, Payment, PaymentKind, Refund
from app.modules.shipping.models import Shipment, ShipmentStatus, ShipmentTrackingEvent
from app.modules.users.models import User

router = APIRouter(tags=["admin: orders"])


def mask_email(value: str) -> str:
    if not value or "@" not in value:
        return value
    local, domain = value.split("@", 1)
    return f"{local[:1]}***@{domain}"


def mask_phone(value: str) -> str:
    return f"{value[:4]}***{value[-2:]}" if value and len(value) > 6 else value


class AdminOrderListItem(CamelModel):
    id: uuid.UUID
    number: str
    status: str
    payment_status: str
    fulfillment_status: str
    market: str
    total: Money
    item_count: int
    customer_name: str
    customer_email: str
    customer_phone: str
    shipping_method_title: str
    payment_method_title: str
    requires_attention: bool
    is_demo: bool
    created_at: datetime


class NoteOut(CamelModel):
    id: uuid.UUID
    author_user_id: uuid.UUID | None
    body: str
    created_at: datetime


class HistoryOut(CamelModel):
    kind: str
    from_status: str | None
    to_status: str
    actor_type: str
    actor_user_id: uuid.UUID | None
    comment: str
    created_at: datetime


class PaymentAdminOut(CamelModel):
    id: uuid.UUID
    provider: str
    provider_payment_id: str | None
    amount: int
    currency: str
    status: str
    refunded_amount: int
    failure_reason: str | None
    created_at: datetime
    captured_at: datetime | None


class RefundAdminOut(CamelModel):
    id: uuid.UUID
    order_id: uuid.UUID
    amount: int
    currency: str
    status: str
    provider: str
    is_manual: bool
    reason: str
    return_id: uuid.UUID | None
    created_at: datetime
    completed_at: datetime | None


class ShipmentAdminOut(CamelModel):
    id: uuid.UUID
    provider: str
    method_code: str
    status: str
    carrier_name: str | None
    tracking_number: str | None
    tracking_url: str | None
    shipped_at: datetime | None
    delivered_at: datetime | None


class ItemMarkingOut(CamelModel):
    order_item_id: uuid.UUID
    sku: str
    quantity: int
    requires_marking: bool
    codes: list[str]


class FiscalOut(CamelModel):
    id: uuid.UUID
    type: str
    status: str
    provider: str
    created_at: datetime


class AdminOrderOut(OrderOut):
    user_id: uuid.UUID | None
    customer_first_name: str
    customer_last_name: str
    shipping_address: dict
    requires_attention: bool
    attention_reason: str | None
    allowed_transitions: list[str]
    tax_details: dict
    notes: list[NoteOut]
    full_history: list[HistoryOut]
    payments: list[PaymentAdminOut]
    refunds: list[RefundAdminOut]
    shipments_admin: list[ShipmentAdminOut]
    reservations: list[dict]
    marking: list[ItemMarkingOut]
    fiscal_receipts: list[FiscalOut]
    paid_amount: Money
    refunded_amount: Money


class TransitionIn(CamelModel):
    to: OrderStatus
    comment: str = Field("", max_length=500)


class NoteIn(CamelModel):
    body: str = Field(min_length=1, max_length=5000)


class ShipmentIn(CamelModel):
    carrier_name: str | None = Field(None, max_length=120)
    tracking_number: str | None = Field(None, max_length=80)
    tracking_url: str | None = Field(None, max_length=500, pattern=r"^https://")
    status: (
        Literal["pending", "created", "in_transit", "ready_for_pickup", "delivered", "returned_to_sender", "cancelled"]
        | None
    ) = None


class TrackingEventIn(CamelModel):
    status: str = Field(max_length=40)
    description: str = Field("", max_length=500)
    location: str | None = Field(None, max_length=200)
    occurred_at: datetime


class ShippingCostIn(CamelModel):
    amount: int = Field(ge=0, le=10_000_000)


class RefundIn(CamelModel):
    amount: int = Field(gt=0)
    reason: str = Field(min_length=3, max_length=300)


class MarkingAssignIn(CamelModel):
    order_item_id: uuid.UUID
    codes: list[str] = Field(min_length=1, max_length=99)


def _apply_filters(
    stmt, q, statuses, payment_status, fulfillment_status, market, date_from, date_to, attention, user_id
):  # type: ignore[no-untyped-def]
    if q:
        term = q.strip()
        like = f"%{escape_like(term)}%"
        conds = [
            Order.number.ilike(like),
            Order.customer_email.ilike(like),
            Order.customer_last_name.ilike(like),
            Order.customer_first_name.ilike(like),
        ]
        phone = normalize_any_phone(term)
        if phone:
            conds.append(Order.customer_phone == phone)
        stmt = stmt.where(or_(*conds))
    if statuses:
        stmt = stmt.where(Order.status.in_([s.strip() for s in statuses.split(",")]))
    if payment_status:
        stmt = stmt.where(Order.payment_status == payment_status)
    if fulfillment_status:
        stmt = stmt.where(Order.fulfillment_status == fulfillment_status)
    if market:
        stmt = stmt.where(Order.market == market)
    if date_from:
        stmt = stmt.where(Order.created_at >= datetime.combine(date_from, time.min).astimezone())
    if date_to:
        stmt = stmt.where(Order.created_at < datetime.combine(date_to + timedelta(days=1), time.min).astimezone())
    if attention is not None:
        stmt = stmt.where(Order.requires_attention.is_(attention))
    if user_id:
        stmt = stmt.where(Order.user_id == user_id)
    return stmt


def _list_item(o: Order, pii: bool) -> AdminOrderListItem:
    return AdminOrderListItem(
        id=o.id,
        number=o.number,
        status=o.status,
        payment_status=o.payment_status,
        fulfillment_status=o.fulfillment_status,
        market=o.market,
        total=Money(amount=o.total_amount, currency=o.currency),
        item_count=sum(i.quantity for i in o.items),
        customer_name=o.customer_name,
        customer_email=o.customer_email if pii else mask_email(o.customer_email),
        customer_phone=o.customer_phone if pii else mask_phone(o.customer_phone),
        shipping_method_title=o.shipping_method_title,
        payment_method_title=o.payment_method_title,
        requires_attention=o.requires_attention,
        is_demo=o.is_demo,
        created_at=o.created_at,
    )


@router.get("/orders", response_model=Page[AdminOrderListItem], summary="Список заказов: поиск и фильтры")
async def list_orders(
    q: Annotated[str | None, Query(max_length=100, description="Номер, email, телефон, фамилия")] = None,
    status_: Annotated[str | None, Query(alias="status", description="Статусы через запятую")] = None,
    payment_status: str | None = None,
    fulfillment_status: str | None = None,
    market: Literal["RU", "TM"] | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    requires_attention: bool | None = None,
    user_id: uuid.UUID | None = None,
    sort: Literal["created_desc", "created_asc", "total_desc", "total_asc"] = "created_desc",
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=200)] = 50,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.orders_read)),
):
    stmt = _apply_filters(
        select(Order),
        q,
        status_,
        payment_status,
        fulfillment_status,
        market,
        date_from,
        date_to,
        requires_attention,
        user_id,
    )
    order = {
        "created_desc": Order.created_at.desc(),
        "created_asc": Order.created_at.asc(),
        "total_desc": Order.total_amount.desc(),
        "total_asc": Order.total_amount.asc(),
    }[sort]
    items, total = await paginate(session, stmt.order_by(order, Order.id), page, page_size)
    pii = actor.can(P.customers_pii_read)
    return Page(items=[_list_item(o, pii) for o in items], page=page, page_size=page_size, total=total)


@router.get("/orders/export.csv", summary="Экспорт заказов (CSV)")
async def export_orders(
    q: str | None = None,
    status_: Annotated[str | None, Query(alias="status")] = None,
    date_from: date | None = None,
    date_to: date | None = None,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.orders_export)),
):
    stmt = _apply_filters(select(Order), q, status_, None, None, None, date_from, date_to, None, None)
    rows = (await session.scalars(stmt.order_by(Order.created_at.desc()).limit(50_000))).all()
    pii = actor.can(P.customers_pii_read)
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        [
            "number",
            "created_at",
            "status",
            "payment_status",
            "fulfillment_status",
            "market",
            "currency",
            "subtotal",
            "discount",
            "shipping",
            "total",
            "promo_code",
            "customer_name",
            "customer_email",
            "customer_phone",
            "shipping_method",
            "payment_method",
            "items",
        ]
    )
    for o in rows:
        writer.writerow(
            [
                o.number,
                o.created_at.isoformat(),
                o.status,
                o.payment_status,
                o.fulfillment_status,
                o.market,
                o.currency,
                o.subtotal_amount,
                o.discount_amount,
                o.shipping_amount if o.shipping_amount is not None else "",
                o.total_amount,
                o.promo_code or "",
                o.customer_name,
                o.customer_email if pii else mask_email(o.customer_email),
                o.customer_phone if pii else mask_phone(o.customer_phone),
                o.shipping_method_code,
                o.payment_method_code,
                "; ".join(f"{i.sku}×{i.quantity}" for i in o.items),
            ]
        )
    await record(
        session,
        actor,
        "order.export",
        entity_type="order",
        category="data_access",
        changes={"rows": len(rows), "pii": pii},
    )
    await session.commit()
    return Response(
        content="﻿" + buffer.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="skos-orders.csv"'},
    )


async def admin_order_out(session: AsyncSession, order: Order, actor: Actor) -> AdminOrderOut:
    pii = actor.can(P.customers_pii_read)
    base = await orders.order_out(session, order)
    data = base.model_dump()
    if not pii:
        data["recipient"]["email"] = mask_email(order.customer_email)
        data["recipient"]["phone"] = mask_phone(order.customer_phone)
    notes = (
        await session.scalars(select(OrderNote).where(OrderNote.order_id == order.id).order_by(OrderNote.created_at))
    ).all()
    history = (
        await session.scalars(
            select(OrderStatusHistory)
            .where(OrderStatusHistory.order_id == order.id)
            .order_by(OrderStatusHistory.created_at)
        )
    ).all()
    payment_rows = (
        await session.scalars(select(Payment).where(Payment.order_id == order.id).order_by(Payment.created_at))
    ).all()
    refunds = (
        await session.scalars(select(Refund).where(Refund.order_id == order.id).order_by(Refund.created_at))
    ).all()
    shipments = (await session.scalars(select(Shipment).where(Shipment.order_id == order.id))).all()
    reservations = (
        await session.scalars(select(InventoryReservation).where(InventoryReservation.order_id == order.id))
    ).all()
    receipts = (await session.scalars(select(FiscalReceipt).where(FiscalReceipt.order_id == order.id))).all()
    codes = (
        await session.execute(
            select(MarkingCode.order_item_id, MarkingCode.code).where(
                MarkingCode.order_item_id.in_([i.id for i in order.items])
            )
        )
    ).all()
    codes_by_item: dict[uuid.UUID, list[str]] = {}
    for item_id, code in codes:
        codes_by_item.setdefault(item_id, []).append(code)
    allowed = [s.value for s in TRANSITIONS[OrderStatus(order.status)] if s not in SYSTEM_ONLY_TARGETS]
    if pii:
        await record(session, actor, "order.pii_view", entity_type="order", entity_id=order.id, category="data_access")
        await session.commit()
    address = dict(order.shipping_address or {})
    if not pii:
        address = {k: v for k, v in address.items() if k in ("country", "region", "regionName", "pickupPointName")}
    return AdminOrderOut(
        **data,
        user_id=order.user_id,
        customer_first_name=order.customer_first_name,
        customer_last_name=order.customer_last_name,
        shipping_address=address,
        requires_attention=order.requires_attention,
        attention_reason=order.attention_reason,
        allowed_transitions=allowed,
        tax_details=order.tax_details or {},
        notes=[NoteOut.model_validate(n) for n in notes],
        full_history=[HistoryOut.model_validate(h) for h in history],
        payments=[PaymentAdminOut.model_validate(p) for p in payment_rows],
        refunds=[RefundAdminOut.model_validate(r) for r in refunds],
        shipments_admin=[ShipmentAdminOut.model_validate(s) for s in shipments],
        reservations=[
            {
                "variantId": str(r.variant_id),
                "quantity": r.quantity,
                "status": r.status,
                "expiresAt": r.expires_at.isoformat() if r.expires_at else None,
            }
            for r in reservations
        ],
        marking=[
            ItemMarkingOut(
                order_item_id=i.id,
                sku=i.sku,
                quantity=i.quantity,
                requires_marking=i.requires_marking,
                codes=codes_by_item.get(i.id, []) if actor.can(P.marking_manage) else [],
            )
            for i in order.items
        ],
        fiscal_receipts=[FiscalOut.model_validate(r) for r in receipts],
        paid_amount=Money(amount=order.paid_amount, currency=order.currency),
        refunded_amount=Money(amount=order.refunded_amount, currency=order.currency),
    )


async def _order(session: AsyncSession, order_id: uuid.UUID, *, lock: bool = False) -> Order:
    if lock:
        return await orders.lock_order(session, order_id)
    order = await session.get(Order, order_id)
    if order is None:
        raise NotFoundError("Заказ не найден")
    return order


@router.get("/orders/{order_id}", response_model=AdminOrderOut)
async def get_order(
    order_id: uuid.UUID, session: AsyncSession = Depends(get_session), actor: Actor = Depends(require(P.orders_read))
):
    return await admin_order_out(session, await _order(session, order_id), actor)


@router.post(
    "/orders/{order_id}/transitions",
    response_model=AdminOrderOut,
    summary="Изменить статус (по правилам state machine)",
)
async def transition(
    order_id: uuid.UUID,
    body: TransitionIn,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.orders_write)),
):
    order = await _order(session, order_id, lock=True)
    previous = order.status
    if (
        body.to == OrderStatus.cancelled
        and order.payment_status in ("paid", "partially_refunded")
        and not actor.can(P.refunds_create)
    ):
        from app.core.errors import ForbiddenError

        raise ForbiddenError(
            "Отмена оплаченного заказа требует права refunds.create", details={"missing": [P.refunds_create]}
        )
    try:
        await orders.transition(session, order, body.to, actor=actor, actor_type=ActorType.admin, comment=body.comment)
    except ConflictError:
        await session.rollback()
        from app.modules.admin.audit import record_standalone

        await record_standalone(
            actor,
            "order.transition",
            entity_type="order",
            entity_id=order_id,
            result="denied",
            changes={"from": previous, "to": body.to},
        )
        raise
    await record(
        session,
        actor,
        "order.transition",
        entity_type="order",
        entity_id=order.id,
        changes={"status": {"from": previous, "to": body.to}, "comment": body.comment},
    )
    await session.commit()
    return await admin_order_out(session, order, actor)


@router.post(
    "/orders/{order_id}/notes",
    response_model=NoteOut,
    status_code=status.HTTP_201_CREATED,
    summary="Внутренний комментарий",
)
async def add_note(
    order_id: uuid.UUID,
    body: NoteIn,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.orders_read)),
):
    await _order(session, order_id)
    note = OrderNote(order_id=order_id, author_user_id=actor.user_id, body=body.body)
    session.add(note)
    await record(session, actor, "order.note", entity_type="order", entity_id=order_id)
    await session.commit()
    return NoteOut.model_validate(note)


@router.put(
    "/orders/{order_id}/shipment", response_model=ShipmentAdminOut, summary="Данные отправления: перевозчик, трек-номер"
)
async def upsert_shipment(
    order_id: uuid.UUID,
    body: ShipmentIn,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.orders_write)),
):
    order = await _order(session, order_id, lock=True)
    if order.status in (OrderStatus.cancelled,):
        raise ConflictError("Заказ отменён", code="order_cancelled")
    shipment = await session.scalar(
        select(Shipment).where(Shipment.order_id == order.id).order_by(Shipment.created_at.desc()).limit(1)
    )
    if shipment is None:
        shipment = Shipment(
            order_id=order.id,
            provider=order.shipping_provider,
            method_code=order.shipping_method_code,
            status=ShipmentStatus.created,
        )
        session.add(shipment)
    for key, value in body.model_dump(exclude_unset=True).items():
        setattr(shipment, key, value)
    await session.flush()
    await record(
        session,
        actor,
        "order.shipment",
        entity_type="order",
        entity_id=order.id,
        changes=body.model_dump(exclude_unset=True),
    )
    await session.commit()
    return ShipmentAdminOut.model_validate(shipment)


@router.post(
    "/orders/{order_id}/shipment/events", status_code=status.HTTP_201_CREATED, summary="Добавить событие отслеживания"
)
async def add_tracking_event(
    order_id: uuid.UUID,
    body: TrackingEventIn,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.orders_write)),
) -> dict:
    shipment = await session.scalar(
        select(Shipment).where(Shipment.order_id == order_id).order_by(Shipment.created_at.desc()).limit(1)
    )
    if shipment is None:
        raise NotFoundError("Отправление не создано")
    session.add(
        ShipmentTrackingEvent(
            shipment_id=shipment.id,
            status=body.status,
            description=body.description,
            location=body.location,
            occurred_at=body.occurred_at,
            source="manual",
        )
    )
    await record(
        session,
        actor,
        "order.tracking_event",
        entity_type="order",
        entity_id=order_id,
        changes=body.model_dump(mode="json"),
    )
    await session.commit()
    return {"ok": True}


@router.patch(
    "/orders/{order_id}/shipping-cost",
    response_model=AdminOrderOut,
    summary="Установить стоимость доставки (если она рассчитывалась магазином)",
)
async def set_shipping_cost(
    order_id: uuid.UUID,
    body: ShippingCostIn,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.orders_write)),
):
    order = await _order(session, order_id, lock=True)
    if order.payment_kind == PaymentKind.online or order.paid_amount > 0:
        raise ConflictError("Стоимость доставки нельзя менять после/для онлайн-оплаты", code="shipping_cost_locked")
    if order.status not in (OrderStatus.pending_confirmation, OrderStatus.processing, OrderStatus.packed):
        raise ConflictError("Стоимость доставки можно изменить до отгрузки", code="shipping_cost_locked")
    previous = order.shipping_amount
    order.shipping_amount = body.amount
    order.shipping_is_final = True
    order.total_amount = order.subtotal_amount - order.discount_amount + body.amount
    await record(
        session,
        actor,
        "order.shipping_cost",
        entity_type="order",
        entity_id=order.id,
        changes={"shipping": {"from": previous, "to": body.amount}, "total": order.total_amount},
    )
    await session.commit()
    return await admin_order_out(session, order, actor)


@router.post(
    "/orders/{order_id}/refunds",
    response_model=RefundAdminOut,
    status_code=status.HTTP_201_CREATED,
    summary="Возврат денег (полный или частичный)",
)
async def create_refund(
    order_id: uuid.UUID,
    body: RefundIn,
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key", max_length=100)] = None,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.refunds_create)),
):
    if not idempotency_key or len(idempotency_key) < 8:
        raise AppError("Заголовок Idempotency-Key обязателен", code="idempotency_key_required", status_code=400)
    order = await _order(session, order_id, lock=True)
    refund = await payments.refund_order(
        session,
        order,
        amount=body.amount,
        reason=body.reason,
        actor=actor,
        idempotency_key=f"admin-{order.id}-{idempotency_key}",
    )
    await session.commit()
    return RefundAdminOut.model_validate(refund)


@router.post(
    "/orders/{order_id}/mark-paid",
    response_model=AdminOrderOut,
    summary="Отметить оплату при получении (наличные/карта курьеру)",
)
async def mark_paid_offline(
    order_id: uuid.UUID, session: AsyncSession = Depends(get_session), actor: Actor = Depends(require(P.orders_write))
):
    order = await _order(session, order_id, lock=True)
    await payments.record_offline_payment(session, order, actor)
    await session.commit()
    return await admin_order_out(session, order, actor)


@router.post("/orders/{order_id}/resolve-attention", response_model=AdminOrderOut)
async def resolve_attention(
    order_id: uuid.UUID,
    body: NoteIn,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.orders_write)),
):
    order = await _order(session, order_id, lock=True)
    order.requires_attention, previous = False, order.attention_reason
    order.attention_reason = None
    session.add(OrderNote(order_id=order.id, author_user_id=actor.user_id, body=f"Решено: {body.body}"))
    await record(
        session,
        actor,
        "order.attention_resolved",
        entity_type="order",
        entity_id=order.id,
        changes={"reason": previous, "resolution": body.body},
    )
    await session.commit()
    return await admin_order_out(session, order, actor)


@router.post(
    "/orders/{order_id}/marking-codes",
    response_model=list[ItemMarkingOut],
    summary="Привязать коды маркировки к позиции (сканирование при сборке)",
)
async def assign_marking_codes(
    order_id: uuid.UUID,
    body: MarkingAssignIn,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.marking_manage)),
):
    order = await _order(session, order_id, lock=True)
    if order.status not in (
        OrderStatus.paid,
        OrderStatus.processing,
        OrderStatus.packed,
        OrderStatus.pending_confirmation,
    ):
        raise ConflictError("Коды привязываются до отгрузки", code="marking_locked")
    item = next((i for i in order.items if i.id == body.order_item_id), None)
    if item is None:
        raise NotFoundError("Позиция не найдена")
    assigned = (
        await session.scalar(select(func.count()).select_from(MarkingCode).where(MarkingCode.order_item_id == item.id))
        or 0
    )
    if assigned + len(body.codes) > item.quantity:
        raise ValidationFailed("Кодов больше, чем единиц товара", field_errors={"codes": ["too_many"]})
    rows = (await session.scalars(select(MarkingCode).where(MarkingCode.code.in_(body.codes)).with_for_update())).all()
    by_code = {r.code: r for r in rows}
    errors = {}
    for code in body.codes:
        row = by_code.get(code)
        if row is None:
            errors[code] = "not_found"
        elif row.variant_id != item.variant_id:
            errors[code] = "wrong_variant"
        elif row.status not in (MarkingCodeStatus.received, MarkingCodeStatus.returned):
            errors[code] = f"status_{row.status}"
    if errors:
        raise ValidationFailed("Некорректные коды маркировки", details={"codes": errors})
    for code in body.codes:
        row = by_code[code]
        row.status, row.order_item_id = MarkingCodeStatus.reserved, item.id
        row.history = [
            *row.history,
            {"status": "reserved", "at": datetime.now().astimezone().isoformat(), "orderId": str(order.id)},
        ]
    await record(
        session,
        actor,
        "marking.assign",
        entity_type="order",
        entity_id=order.id,
        changes={"orderItemId": str(item.id), "count": len(body.codes)},
    )
    await session.commit()
    out = await admin_order_out(session, order, actor)
    return out.marking


# ── Payments & refunds overview ──────────────────────────────────────────────


@router.get("/payments", response_model=Page[PaymentAdminOut], tags=["admin: payments"])
async def list_payments(
    status_: Annotated[str | None, Query(alias="status")] = None,
    provider: str | None = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=200)] = 50,
    session: AsyncSession = Depends(get_session),
    _: Actor = Depends(require(P.payments_read)),
):
    stmt = select(Payment)
    if status_:
        stmt = stmt.where(Payment.status == status_)
    if provider:
        stmt = stmt.where(Payment.provider == provider)
    items, total = await paginate(session, stmt.order_by(Payment.created_at.desc()), page, page_size)
    return Page(items=[PaymentAdminOut.model_validate(p) for p in items], page=page, page_size=page_size, total=total)


@router.get("/refunds", response_model=Page[RefundAdminOut], tags=["admin: payments"])
async def list_refunds(
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=200)] = 50,
    session: AsyncSession = Depends(get_session),
    _: Actor = Depends(require(P.payments_read)),
):
    items, total = await paginate(session, select(Refund).order_by(Refund.created_at.desc()), page, page_size)
    return Page(items=[RefundAdminOut.model_validate(r) for r in items], page=page, page_size=page_size, total=total)


_ = User
