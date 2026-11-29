from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import Boolean, CheckConstraint, ForeignKey, Index, Integer, String, UniqueConstraint, func, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, UUIDPk, utcnow
from app.db.types import enum_check, enum_column


class MovementReason(StrEnum):
    receipt = "receipt"  # поступление
    adjustment = "adjustment"  # ручная корректировка
    inventory_count = "inventory_count"  # инвентаризация
    damage = "damage"  # брак / порча
    reservation = "reservation"
    reservation_release = "reservation_release"
    sale = "sale"  # финальное списание при отгрузке
    return_restock = "return_restock"
    import_ = "import"


class ReservationStatus(StrEnum):
    active = "active"
    released = "released"
    consumed = "consumed"
    expired = "expired"


class Warehouse(UUIDPk, Base):
    __tablename__ = "warehouses"

    code: Mapped[str] = mapped_column(String(40), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    address: Mapped[str] = mapped_column(String(300), default="", server_default="")
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")


class Inventory(UUIDPk, Base):
    """Stock of one variant in one warehouse. available = on_hand - reserved.

    The CHECK constraints are the last line of defence against overselling: even a buggy code path
    cannot commit reserved > on_hand.
    """

    __tablename__ = "inventory"
    __table_args__ = (
        UniqueConstraint("variant_id", "warehouse_id", name="uq_inventory_variant_warehouse"),
        CheckConstraint("on_hand >= 0", name="on_hand_non_negative"),
        CheckConstraint("reserved >= 0", name="reserved_non_negative"),
        CheckConstraint("reserved <= on_hand", name="reserved_le_on_hand"),
    )

    variant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("product_variants.id", ondelete="CASCADE"))
    warehouse_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("warehouses.id", ondelete="RESTRICT"))
    on_hand: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    reserved: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    low_stock_threshold: Mapped[int | None] = mapped_column(Integer)
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow, onupdate=utcnow)

    # Not eager: stock rows are locked with SELECT … FOR UPDATE, which cannot target outer-joined tables.
    variant = relationship("ProductVariant", lazy="raise")
    warehouse: Mapped[Warehouse] = relationship(lazy="raise")

    @property
    def available(self) -> int:
        return self.on_hand - self.reserved


class InventoryMovement(UUIDPk, Base):
    """Append-only stock ledger: every change of on_hand/reserved is recorded with a reason."""

    __tablename__ = "inventory_movements"
    __table_args__ = (
        Index("ix_inventory_movements_variant_created", "variant_id", "created_at"),
        Index("ix_inventory_movements_order_id", "order_id"),
        enum_check("reason", MovementReason),
    )

    variant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("product_variants.id", ondelete="CASCADE"))
    warehouse_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("warehouses.id", ondelete="RESTRICT"))
    delta_on_hand: Mapped[int] = mapped_column(Integer, default=0)
    delta_reserved: Mapped[int] = mapped_column(Integer, default=0)
    on_hand_after: Mapped[int] = mapped_column(Integer)
    reserved_after: Mapped[int] = mapped_column(Integer)
    reason: Mapped[str] = enum_column(MovementReason)
    comment: Mapped[str] = mapped_column(String(500), default="", server_default="")
    order_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("orders.id", ondelete="SET NULL"))
    return_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("returns.id", ondelete="SET NULL"))
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)


class InventoryReservation(UUIDPk, Base):
    __tablename__ = "inventory_reservations"
    __table_args__ = (
        Index("ix_inventory_reservations_order_id", "order_id"),
        Index(
            "ix_inventory_reservations_active_expiry",
            "expires_at",
            postgresql_where=text("status = 'active' AND expires_at IS NOT NULL"),
        ),
        CheckConstraint("quantity > 0", name="quantity_positive"),
        enum_check("status", ReservationStatus),
    )

    order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"))
    order_item_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("order_items.id", ondelete="CASCADE"))
    variant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("product_variants.id", ondelete="RESTRICT"))
    warehouse_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("warehouses.id", ondelete="RESTRICT"))
    quantity: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = enum_column(ReservationStatus, default=ReservationStatus.active)
    expires_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)
    closed_at: Mapped[datetime | None]
