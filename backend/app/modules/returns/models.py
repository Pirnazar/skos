from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import Boolean, CheckConstraint, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, Timestamps, UUIDPk
from app.db.types import enum_check, enum_column


class ReturnStatus(StrEnum):
    requested = "requested"
    approved = "approved"
    rejected = "rejected"
    received = "received"
    refunded = "refunded"
    cancelled = "cancelled"


class ReturnReason(StrEnum):
    size_mismatch = "size_mismatch"
    not_as_described = "not_as_described"
    defect = "defect"
    changed_mind = "changed_mind"
    wrong_item = "wrong_item"
    other = "other"


class ItemCondition(StrEnum):
    resellable = "resellable"
    damaged = "damaged"


class Return(UUIDPk, Timestamps, Base):
    __tablename__ = "returns"
    __table_args__ = (enum_check("status", ReturnStatus), Index("ix_returns_order_id", "order_id"))

    number: Mapped[str] = mapped_column(String(20), unique=True)
    order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("orders.id", ondelete="RESTRICT"))
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    status: Mapped[str] = enum_column(ReturnStatus, default=ReturnStatus.requested)
    reason: Mapped[str] = mapped_column(String(32))
    customer_comment: Mapped[str] = mapped_column(String(1000), default="", server_default="")
    decision_comment: Mapped[str | None] = mapped_column(String(1000))
    decided_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    decided_at: Mapped[datetime | None]
    received_at: Mapped[datetime | None]
    refund_shipping: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    refund_amount: Mapped[int | None] = mapped_column(Integer)
    refund_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("refunds.id", ondelete="SET NULL", use_alter=True))
    refunded_at: Mapped[datetime | None]

    items: Mapped[list[ReturnItem]] = relationship(lazy="selectin", cascade="all, delete-orphan")


class ReturnItem(UUIDPk, Base):
    __tablename__ = "return_items"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="quantity_positive"),
        enum_check("condition", ItemCondition),
    )

    return_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("returns.id", ondelete="CASCADE"), index=True)
    order_item_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("order_items.id", ondelete="RESTRICT"))
    quantity: Mapped[int] = mapped_column(Integer)
    reason: Mapped[str | None] = mapped_column(String(32))
    condition: Mapped[str | None] = enum_column(ItemCondition, nullable=True)
    restocked: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
