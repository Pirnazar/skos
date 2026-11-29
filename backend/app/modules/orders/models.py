from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    ForeignKey,
    Index,
    Integer,
    Sequence,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, Timestamps, UUIDPk, utcnow
from app.db.types import enum_check, enum_column

order_number_seq = Sequence("order_number_seq", start=1001, metadata=Base.metadata)
return_number_seq = Sequence("return_number_seq", start=101, metadata=Base.metadata)


class OrderStatus(StrEnum):
    pending_payment = "pending_payment"  # online payment awaited
    pending_confirmation = "pending_confirmation"  # offline payment (on delivery): manager confirms the order
    paid = "paid"
    processing = "processing"
    packed = "packed"
    shipped = "shipped"
    delivered = "delivered"
    completed = "completed"
    cancelled = "cancelled"
    return_requested = "return_requested"
    returned = "returned"


class PaymentStatus(StrEnum):
    pending = "pending"  # online payment created / awaited
    awaiting_on_delivery = "awaiting_on_delivery"  # cash / card on delivery
    paid = "paid"
    partially_refunded = "partially_refunded"
    refunded = "refunded"
    cancelled = "cancelled"
    failed = "failed"


class FulfillmentStatus(StrEnum):
    unfulfilled = "unfulfilled"
    packed = "packed"
    shipped = "shipped"
    delivered = "delivered"
    returned = "returned"
    partially_returned = "partially_returned"
    cancelled = "cancelled"


class HistoryKind(StrEnum):
    status = "status"
    payment = "payment"
    fulfillment = "fulfillment"


class ActorType(StrEnum):
    system = "system"
    customer = "customer"
    admin = "admin"
    provider = "provider"


class Order(UUIDPk, Timestamps, Base):
    __tablename__ = "orders"
    __table_args__ = (
        enum_check("status", OrderStatus),
        enum_check("payment_status", PaymentStatus),
        enum_check("fulfillment_status", FulfillmentStatus),
        CheckConstraint("subtotal_amount >= 0", name="subtotal_non_negative"),
        CheckConstraint("discount_amount >= 0 AND discount_amount <= subtotal_amount", name="discount_range"),
        CheckConstraint("total_amount >= 0", name="total_non_negative"),
        Index("ix_orders_user_id_created", "user_id", "created_at"),
        Index("ix_orders_status", "status"),
        Index("ix_orders_created_at", "created_at"),
        Index("ix_orders_customer_email_lower", func.lower(text("customer_email"))),
        Index("ix_orders_customer_phone", "customer_phone"),
    )

    number: Mapped[str] = mapped_column(String(20), unique=True)
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    market: Mapped[str] = mapped_column(String(2))
    currency: Mapped[str] = mapped_column(String(3))
    locale: Mapped[str] = mapped_column(String(5), default="ru")
    status: Mapped[str] = enum_column(OrderStatus)
    payment_status: Mapped[str] = enum_column(PaymentStatus)
    fulfillment_status: Mapped[str] = enum_column(FulfillmentStatus, default=FulfillmentStatus.unfulfilled)

    # ── Customer snapshot (PII; anonymized by retention policy) ──
    customer_first_name: Mapped[str] = mapped_column(String(60))
    customer_last_name: Mapped[str] = mapped_column(String(60))
    customer_email: Mapped[str] = mapped_column(String(254), default="", server_default="")
    customer_phone: Mapped[str] = mapped_column(String(20))
    # ── Delivery snapshot ──
    shipping_method_code: Mapped[str] = mapped_column(String(40))
    shipping_method_title: Mapped[str] = mapped_column(String(200))
    shipping_provider: Mapped[str] = mapped_column(String(40))
    # {"country","region","regionName","city","addressLine","postalCode","pickupPointId","pickupPointName"}
    shipping_address: Mapped[dict] = mapped_column(JSONB, default=dict)
    # ── Payment snapshot ──
    payment_method_code: Mapped[str] = mapped_column(String(40))
    payment_method_title: Mapped[str] = mapped_column(String(200))
    payment_kind: Mapped[str] = mapped_column(String(32))
    payment_provider: Mapped[str] = mapped_column(String(40))
    # ── Totals (minor units) ──
    subtotal_amount: Mapped[int] = mapped_column(Integer)
    discount_amount: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    shipping_amount: Mapped[int | None] = mapped_column(Integer)  # None = calculated by the store later
    shipping_is_final: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    total_amount: Mapped[int] = mapped_column(Integer)
    paid_amount: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    refunded_amount: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # {"sellerVatPayer": bool, "vatIncluded": true, "items": [...]} — fiscal parameters at order time.
    tax_details: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")

    promotion_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("promotions.id", ondelete="SET NULL"))
    promo_code: Mapped[str | None] = mapped_column(String(40))
    comment: Mapped[str] = mapped_column(String(500), default="", server_default="")
    cancel_reason: Mapped[str | None] = mapped_column(String(300))
    requires_attention: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    attention_reason: Mapped[str | None] = mapped_column(String(300))
    # Guest order access token (SHA-256). Returned once in the submit response.
    access_token_hash: Mapped[str | None] = mapped_column(String(64))
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    paid_at: Mapped[datetime | None]
    cancelled_at: Mapped[datetime | None]
    shipped_at: Mapped[datetime | None]
    delivered_at: Mapped[datetime | None]
    completed_at: Mapped[datetime | None]
    anonymized_at: Mapped[datetime | None]

    items: Mapped[list[OrderItem]] = relationship(
        lazy="selectin", cascade="all, delete-orphan", order_by="OrderItem.position"
    )

    @property
    def customer_name(self) -> str:
        return f"{self.customer_first_name} {self.customer_last_name}".strip()


class OrderItem(UUIDPk, Base):
    """Immutable snapshot of a purchased line. Survives catalog edits and deletions."""

    __tablename__ = "order_items"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="quantity_positive"),
        CheckConstraint("unit_price >= 0", name="unit_price_non_negative"),
        CheckConstraint("discount_amount >= 0 AND discount_amount <= unit_price * quantity", name="discount_range"),
        Index("ix_order_items_order_id", "order_id"),
        Index("ix_order_items_product_id", "product_id"),
    )

    order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"))
    position: Mapped[int] = mapped_column(Integer, default=0)
    product_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("products.id", ondelete="SET NULL"))
    variant_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("product_variants.id", ondelete="SET NULL"))
    product_name: Mapped[str] = mapped_column(String(200))
    product_slug: Mapped[str] = mapped_column(String(160))
    product_sku: Mapped[str] = mapped_column(String(64))
    sku: Mapped[str] = mapped_column(String(64))
    color_code: Mapped[str] = mapped_column(String(40))
    color_name: Mapped[str] = mapped_column(String(60))
    size_code: Mapped[str] = mapped_column(String(20))
    size_label: Mapped[str] = mapped_column(String(40))
    image_url: Mapped[str | None] = mapped_column(String(500))
    quantity: Mapped[int] = mapped_column(Integer)
    unit_price: Mapped[int] = mapped_column(Integer)
    compare_at_price: Mapped[int | None] = mapped_column(Integer)
    discount_amount: Mapped[int] = mapped_column(Integer, default=0)  # promo discount allocated to this line
    line_total: Mapped[int] = mapped_column(Integer)  # unit_price * quantity - discount_amount
    vat_code: Mapped[str] = mapped_column(String(10), default="none")
    requires_marking: Mapped[bool] = mapped_column(Boolean, default=False)
    returned_quantity: Mapped[int] = mapped_column(Integer, default=0, server_default="0")

    @property
    def unit_paid_price(self) -> int:
        """Effective price per unit after discount (used for partial refunds)."""
        return self.line_total // self.quantity if self.quantity else 0


class OrderStatusHistory(UUIDPk, Base):
    __tablename__ = "order_status_history"
    __table_args__ = (Index("ix_order_status_history_order_id", "order_id", "created_at"),)

    order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(20), default=HistoryKind.status.value)
    from_status: Mapped[str | None] = mapped_column(String(32))
    to_status: Mapped[str] = mapped_column(String(32))
    actor_type: Mapped[str] = mapped_column(String(20))
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    comment: Mapped[str] = mapped_column(String(500), default="", server_default="")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)


class OrderNote(UUIDPk, Base):
    """Internal staff comment. Never shown to the customer."""

    __tablename__ = "order_notes"
    __table_args__ = (Index("ix_order_notes_order_id", "order_id"),)

    order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"))
    author_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)
