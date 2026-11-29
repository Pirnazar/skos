"""Dashboard & sales analytics.

Definitions (also returned in every response so the admin UI can display them):
* **Revenue** = Σ(paid_amount − refunded_amount) of orders whose payment_status ∈ {paid, partially_refunded,
  refunded}, grouped by currency (no conversion). Cash/card-on-delivery orders count only after staff confirms
  the payment (mark-paid). Unpaid, pending and cancelled-without-payment orders never count.
* **Orders** = all created orders in the period except is_demo, any status.
* **Paid orders** = orders with payment_status ∈ {paid, partially_refunded}.
* **Pending processing** = status ∈ {pending_confirmation, paid, processing, packed}.
* **Top products** = units sold in orders with status not in {cancelled}, excluding returned quantity.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import Date, cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.modules.inventory.models import Inventory
from app.modules.orders.models import Order, OrderItem, OrderStatus, PaymentStatus

REVENUE_STATUSES = (PaymentStatus.paid, PaymentStatus.partially_refunded, PaymentStatus.refunded)
PAID_STATUSES = (PaymentStatus.paid, PaymentStatus.partially_refunded)
PENDING_PROCESSING = (OrderStatus.pending_confirmation, OrderStatus.paid, OrderStatus.processing, OrderStatus.packed)

DEFINITIONS = {
    "revenue": "Σ(оплачено − возвращено) по заказам с paymentStatus ∈ {paid, partially_refunded, refunded}, "
    "по валютам без конвертации; оплата при получении учитывается после подтверждения оплаты",
    "orders": "Все созданные заказы за период (кроме демо), в любом статусе",
    "paidOrders": "paymentStatus ∈ {paid, partially_refunded}",
    "pendingProcessing": "status ∈ {pending_confirmation, paid, processing, packed}",
    "topProducts": "Продано единиц (без отменённых заказов и возвращённых единиц)",
    "lowStock": "Доступно (остаток − резерв) ≤ порога варианта (по умолчанию LOW_STOCK_THRESHOLD)",
    "timezone": "Границы дней — в часовом поясе BUSINESS_TIMEZONE; хранение — UTC",
}


def tz() -> ZoneInfo:
    return ZoneInfo(get_settings().business_timezone)


def day_bounds(day_from: date, day_to: date) -> tuple[datetime, datetime]:
    zone = tz()
    start = datetime.combine(day_from, time.min, tzinfo=zone).astimezone(UTC)
    end = datetime.combine(day_to + timedelta(days=1), time.min, tzinfo=zone).astimezone(UTC)
    return start, end


async def _revenue(session: AsyncSession, start: datetime, end: datetime) -> list[dict]:
    rows = await session.execute(
        select(Order.currency, func.coalesce(func.sum(Order.paid_amount - Order.refunded_amount), 0))
        .where(
            Order.created_at >= start,
            Order.created_at < end,
            Order.is_demo.is_(False),
            Order.payment_status.in_(REVENUE_STATUSES),
        )
        .group_by(Order.currency)
    )
    return [{"amount": int(total), "currency": currency} for currency, total in rows.all()]


async def summary(session: AsyncSession, day_from: date, day_to: date) -> dict:
    start, end = day_bounds(day_from, day_to)
    today = datetime.now(tz()).date()
    t_start, t_end = day_bounds(today, today)
    base = select(func.count()).select_from(Order).where(Order.is_demo.is_(False))
    orders_count = await session.scalar(base.where(Order.created_at >= start, Order.created_at < end)) or 0
    today_count = await session.scalar(base.where(Order.created_at >= t_start, Order.created_at < t_end)) or 0
    paid = (
        await session.scalar(
            base.where(Order.created_at >= start, Order.created_at < end, Order.payment_status.in_(PAID_STATUSES))
        )
        or 0
    )
    pending = await session.scalar(base.where(Order.status.in_(PENDING_PROCESSING))) or 0
    attention = await session.scalar(base.where(Order.requires_attention.is_(True))) or 0
    cancelled = (
        await session.scalar(
            base.where(Order.created_at >= start, Order.created_at < end, Order.status == OrderStatus.cancelled)
        )
        or 0
    )

    threshold = func.coalesce(Inventory.low_stock_threshold, get_settings().low_stock_threshold)
    from app.modules.catalog.models import Product, ProductStatus, ProductVariant, VariantStatus

    low_stock_rows = (
        await session.execute(
            select(ProductVariant.id, ProductVariant.sku, Product.name, Inventory.on_hand - Inventory.reserved)
            .join(Product, Product.id == ProductVariant.product_id)
            .join(Inventory, Inventory.variant_id == ProductVariant.id)
            .where(
                Product.status == ProductStatus.published,
                ProductVariant.status == VariantStatus.active,
                Inventory.on_hand - Inventory.reserved <= threshold,
            )
            .order_by(Inventory.on_hand - Inventory.reserved)
            .limit(20)
        )
    ).all()
    low_stock_total = (
        await session.scalar(
            select(func.count())
            .select_from(ProductVariant)
            .join(Product, Product.id == ProductVariant.product_id)
            .join(Inventory, Inventory.variant_id == ProductVariant.id)
            .where(
                Product.status == ProductStatus.published,
                ProductVariant.status == VariantStatus.active,
                Inventory.on_hand - Inventory.reserved <= threshold,
            )
        )
        or 0
    )

    revenue = await _revenue(session, start, end)
    avg = []
    for r in revenue:
        n = (
            await session.scalar(
                base.where(
                    Order.created_at >= start,
                    Order.created_at < end,
                    Order.payment_status.in_(REVENUE_STATUSES),
                    Order.currency == r["currency"],
                )
            )
            or 0
        )
        avg.append({"amount": r["amount"] // n if n else 0, "currency": r["currency"]})

    return {
        "period": {
            "from": day_from.isoformat(),
            "to": day_to.isoformat(),
            "timezone": get_settings().business_timezone,
        },
        "ordersCount": orders_count,
        "ordersToday": today_count,
        "paidOrders": paid,
        "cancelledOrders": cancelled,
        "pendingProcessing": pending,
        "requiresAttention": attention,
        "revenue": revenue,
        "averageOrderValue": avg,
        "lowStock": {
            "total": low_stock_total,
            "items": [
                {"variantId": str(v), "sku": sku, "productName": name, "available": int(avail)}
                for v, sku, name, avail in low_stock_rows
            ],
        },
        "topProducts": await top_products(session, day_from, day_to, limit=10),
        "definitions": DEFINITIONS,
    }


async def top_products(session: AsyncSession, day_from: date, day_to: date, limit: int = 10) -> list[dict]:
    start, end = day_bounds(day_from, day_to)
    units = func.sum(OrderItem.quantity - OrderItem.returned_quantity)
    rows = await session.execute(
        select(
            OrderItem.product_id,
            OrderItem.product_name,
            OrderItem.product_sku,
            units.label("units"),
            func.sum(OrderItem.line_total).label("gross"),
            Order.currency,
        )
        .join(Order, Order.id == OrderItem.order_id)
        .where(
            Order.created_at >= start,
            Order.created_at < end,
            Order.status != OrderStatus.cancelled,
            Order.is_demo.is_(False),
        )
        .group_by(OrderItem.product_id, OrderItem.product_name, OrderItem.product_sku, Order.currency)
        .order_by(units.desc())
        .limit(limit)
    )
    return [
        {
            "productId": str(pid) if pid else None,
            "name": name,
            "sku": sku,
            "unitsSold": int(u or 0),
            "gross": {"amount": int(g or 0), "currency": cur},
        }
        for pid, name, sku, u, g, cur in rows.all()
    ]


async def sales_series(session: AsyncSession, day_from: date, day_to: date) -> dict:
    start, end = day_bounds(day_from, day_to)
    local_day = cast(func.timezone(get_settings().business_timezone, Order.created_at), Date)
    rows = await session.execute(
        select(
            local_day.label("day"),
            Order.currency,
            func.count(),
            func.coalesce(
                func.sum(Order.paid_amount - Order.refunded_amount).filter(Order.payment_status.in_(REVENUE_STATUSES)),
                0,
            ),
            func.count().filter(Order.payment_status.in_(PAID_STATUSES)),
        )
        .where(Order.created_at >= start, Order.created_at < end, Order.is_demo.is_(False))
        .group_by("day", Order.currency)
        .order_by("day")
    )
    points = [
        {
            "date": day.isoformat(),
            "currency": currency,
            "orders": int(count),
            "paidOrders": int(paid),
            "revenue": {"amount": int(revenue), "currency": currency},
        }
        for day, currency, count, revenue, paid in rows.all()
    ]
    return {
        "from": day_from.isoformat(),
        "to": day_to.isoformat(),
        "granularity": "day",
        "points": points,
        "totals": {"revenue": await _revenue(session, start, end)},
        "definitions": DEFINITIONS,
    }
