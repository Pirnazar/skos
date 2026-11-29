"""Stock operations. All changes happen inside the caller's transaction and are atomic:

* rows are locked with ``SELECT … FOR UPDATE`` in a deterministic order (variant_id) → no deadlocks;
* availability is re-checked under the lock → two concurrent checkouts cannot both take the last unit;
* DB CHECK constraints (reserved <= on_hand, values >= 0) are the final safety net;
* every change writes an ``inventory_movements`` ledger row.

Lifecycle used by orders: reserve at checkout → (paid / confirmed) → consume at shipment (on_hand and
reserved both decrease) or release at cancellation / reservation expiry.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError, NotFoundError, ValidationFailed
from app.modules.inventory.models import (
    Inventory,
    InventoryMovement,
    InventoryReservation,
    MovementReason,
    ReservationStatus,
    Warehouse,
)


@dataclass
class ReserveLine:
    variant_id: uuid.UUID
    quantity: int
    order_item_id: uuid.UUID | None = None


class InsufficientStock(ConflictError):
    code = "insufficient_stock"

    def __init__(self, shortages: dict[uuid.UUID, int]) -> None:
        super().__init__(
            "Недостаточно товара на складе",
            details={"shortages": {str(k): v for k, v in shortages.items()}},
        )
        self.shortages = shortages


async def default_warehouse(session: AsyncSession) -> Warehouse:
    warehouse = await session.scalar(
        select(Warehouse).where(Warehouse.is_default.is_(True), Warehouse.is_active.is_(True))
    )
    if warehouse is None:
        raise NotFoundError("Склад по умолчанию не настроен", code="warehouse_missing")
    return warehouse


async def get_or_create_inventory(
    session: AsyncSession, variant_id: uuid.UUID, warehouse_id: uuid.UUID, *, lock: bool = True
) -> Inventory:
    stmt = select(Inventory).where(Inventory.variant_id == variant_id, Inventory.warehouse_id == warehouse_id)
    if lock:
        stmt = stmt.with_for_update(of=Inventory)
    row = await session.scalar(stmt)
    if row is None:
        row = Inventory(variant_id=variant_id, warehouse_id=warehouse_id, on_hand=0, reserved=0)
        session.add(row)
        await session.flush()
        if lock:
            row = await session.scalar(stmt)  # lock the freshly inserted row
    return row  # type: ignore[return-value]


def _movement(
    inv: Inventory,
    reason: MovementReason,
    *,
    d_on_hand: int = 0,
    d_reserved: int = 0,
    comment: str = "",
    order_id: uuid.UUID | None = None,
    return_id: uuid.UUID | None = None,
    actor_user_id: uuid.UUID | None = None,
) -> InventoryMovement:
    return InventoryMovement(
        variant_id=inv.variant_id,
        warehouse_id=inv.warehouse_id,
        delta_on_hand=d_on_hand,
        delta_reserved=d_reserved,
        on_hand_after=inv.on_hand,
        reserved_after=inv.reserved,
        reason=reason,
        comment=comment[:500],
        order_id=order_id,
        return_id=return_id,
        actor_user_id=actor_user_id,
    )


async def _lock_rows(
    session: AsyncSession, variant_ids: list[uuid.UUID], warehouse_id: uuid.UUID
) -> dict[uuid.UUID, Inventory]:
    rows = (
        await session.scalars(
            select(Inventory)
            .where(Inventory.variant_id.in_(variant_ids), Inventory.warehouse_id == warehouse_id)
            .order_by(Inventory.variant_id)
            .with_for_update(of=Inventory)
        )
    ).all()
    return {r.variant_id: r for r in rows}


async def reserve(
    session: AsyncSession, order_id: uuid.UUID, lines: list[ReserveLine], expires_at: datetime | None
) -> list[InventoryReservation]:
    """Reserves all lines or none (raises InsufficientStock with the per-variant shortage)."""
    warehouse = await default_warehouse(session)
    needed: dict[uuid.UUID, int] = {}
    for line in lines:
        needed[line.variant_id] = needed.get(line.variant_id, 0) + line.quantity
    rows = await _lock_rows(session, sorted(needed), warehouse.id)
    shortages = {
        vid: qty - (rows[vid].available if vid in rows else 0)
        for vid, qty in needed.items()
        if vid not in rows or rows[vid].available < qty
    }
    if shortages:
        raise InsufficientStock(shortages)

    reservations = []
    for line in lines:
        inv = rows[line.variant_id]
        inv.reserved += line.quantity
        session.add(_movement(inv, MovementReason.reservation, d_reserved=line.quantity, order_id=order_id))
        reservation = InventoryReservation(
            order_id=order_id,
            order_item_id=line.order_item_id,
            variant_id=line.variant_id,
            warehouse_id=warehouse.id,
            quantity=line.quantity,
            status=ReservationStatus.active,
            expires_at=expires_at,
        )
        session.add(reservation)
        reservations.append(reservation)
    await session.flush()
    return reservations


async def _active_reservations(session: AsyncSession, order_id: uuid.UUID) -> list[InventoryReservation]:
    rows = list(
        (
            await session.scalars(
                select(InventoryReservation)
                .where(
                    InventoryReservation.order_id == order_id, InventoryReservation.status == ReservationStatus.active
                )
                .order_by(InventoryReservation.variant_id)
                .with_for_update()
            )
        ).all()
    )
    # Re-check in memory too: a reservation closed earlier in this transaction must never be closed twice.
    return [r for r in rows if r.status == ReservationStatus.active]


async def release_order(
    session: AsyncSession, order_id: uuid.UUID, *, expired: bool = False, actor_user_id: uuid.UUID | None = None
) -> int:
    """Returns reserved units to sale. Idempotent: already released reservations are skipped."""
    reservations = await _active_reservations(session, order_id)
    if not reservations:
        return 0
    released = 0
    for res in reservations:
        inv = await get_or_create_inventory(session, res.variant_id, res.warehouse_id)
        inv.reserved -= res.quantity
        res.status = ReservationStatus.expired if expired else ReservationStatus.released
        res.closed_at = datetime.now(UTC)
        session.add(
            _movement(
                inv,
                MovementReason.reservation_release,
                d_reserved=-res.quantity,
                order_id=order_id,
                comment="expired" if expired else "",
                actor_user_id=actor_user_id,
            )
        )
        released += res.quantity
    return released


async def consume_order(session: AsyncSession, order_id: uuid.UUID, actor_user_id: uuid.UUID | None = None) -> int:
    """Final write-off at shipment: units leave the warehouse (on_hand↓ and reserved↓)."""
    reservations = await _active_reservations(session, order_id)
    consumed = 0
    for res in reservations:
        inv = await get_or_create_inventory(session, res.variant_id, res.warehouse_id)
        inv.reserved -= res.quantity
        inv.on_hand -= res.quantity
        res.status = ReservationStatus.consumed
        res.closed_at = datetime.now(UTC)
        session.add(
            _movement(
                inv,
                MovementReason.sale,
                d_on_hand=-res.quantity,
                d_reserved=-res.quantity,
                order_id=order_id,
                actor_user_id=actor_user_id,
            )
        )
        consumed += res.quantity
    return consumed


async def set_reservation_expiry(session: AsyncSession, order_id: uuid.UUID, expires_at: datetime | None) -> None:
    for res in await _active_reservations(session, order_id):
        res.expires_at = expires_at


async def try_rereserve(session: AsyncSession, order_id: uuid.UUID, lines: list[ReserveLine]) -> bool:
    """Used when a payment succeeds after its reservation expired. Never oversells."""
    try:
        async with session.begin_nested():
            await reserve(session, order_id, lines, expires_at=None)
        return True
    except InsufficientStock:
        return False


async def adjust(
    session: AsyncSession,
    *,
    variant_id: uuid.UUID,
    warehouse_id: uuid.UUID | None,
    delta: int | None = None,
    set_on_hand: int | None = None,
    reason: MovementReason,
    comment: str,
    actor_user_id: uuid.UUID | None,
) -> Inventory:
    if (delta is None) == (set_on_hand is None):
        raise ValidationFailed("Укажите либо delta, либо onHand", code="invalid_adjustment")
    if reason in (MovementReason.reservation, MovementReason.reservation_release, MovementReason.sale):
        raise ValidationFailed("Эта причина зарезервирована для системных операций", code="invalid_reason")
    warehouse_id = warehouse_id or (await default_warehouse(session)).id
    inv = await get_or_create_inventory(session, variant_id, warehouse_id)
    change = delta if delta is not None else (set_on_hand or 0) - inv.on_hand
    new_on_hand = inv.on_hand + change
    if new_on_hand < inv.reserved:
        raise ConflictError(
            "Нельзя уменьшить остаток ниже зарезервированного количества",
            code="below_reserved",
            details={"onHand": inv.on_hand, "reserved": inv.reserved, "requested": new_on_hand},
        )
    inv.on_hand = new_on_hand
    session.add(_movement(inv, reason, d_on_hand=change, comment=comment, actor_user_id=actor_user_id))
    await session.flush()
    return inv


async def restock_return(
    session: AsyncSession,
    *,
    variant_id: uuid.UUID,
    quantity: int,
    return_id: uuid.UUID,
    actor_user_id: uuid.UUID | None,
) -> None:
    warehouse = await default_warehouse(session)
    inv = await get_or_create_inventory(session, variant_id, warehouse.id)
    inv.on_hand += quantity
    session.add(
        _movement(
            inv,
            MovementReason.return_restock,
            d_on_hand=quantity,
            return_id=return_id,
            actor_user_id=actor_user_id,
        )
    )
