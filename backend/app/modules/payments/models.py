from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import Boolean, CheckConstraint, ForeignKey, Index, Integer, String, UniqueConstraint, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, Timestamps, UUIDPk, utcnow
from app.db.types import enum_check, enum_column


class PaymentKind(StrEnum):
    online = "online"
    cash_on_delivery = "cash_on_delivery"
    card_on_delivery = "card_on_delivery"


class TransactionStatus(StrEnum):
    pending = "pending"
    waiting_for_capture = "waiting_for_capture"
    succeeded = "succeeded"
    cancelled = "cancelled"
    failed = "failed"


class RefundStatus(StrEnum):
    pending = "pending"
    succeeded = "succeeded"
    failed = "failed"


class ReceiptType(StrEnum):
    income = "income"  # приход
    income_return = "income_return"  # возврат прихода


class ReceiptStatus(StrEnum):
    pending = "pending"
    sent_with_payment = "sent_with_payment"  # passed to the acquirer's fiscal service in the payment request
    registered = "registered"
    failed = "failed"
    not_required = "not_required"


class PaymentMethod(UUIDPk, Timestamps, Base):
    """Store payment configuration per market (no secrets — credentials live in env)."""

    __tablename__ = "payment_methods"
    __table_args__ = (UniqueConstraint("market", "code"), enum_check("kind", PaymentKind))

    code: Mapped[str] = mapped_column(String(40))
    market: Mapped[str] = mapped_column(String(2))
    kind: Mapped[str] = enum_column(PaymentKind)
    provider: Mapped[str] = mapped_column(String(40))  # offline | mock | yookassa | tbank
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(String(500), default="", server_default="")
    translations: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
    is_enabled: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    unavailable_reason: Mapped[str | None] = mapped_column(String(300))
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # Allowed shipping method codes (null = any), e.g. cash only with courier/pickup.
    shipping_method_codes: Mapped[list | None] = mapped_column(JSONB)


class Payment(UUIDPk, Timestamps, Base):
    __tablename__ = "payments"
    __table_args__ = (
        UniqueConstraint("provider", "provider_payment_id", name="uq_payments_provider_payment_id"),
        # Double-charge protection: at most one live (pending/succeeded) payment per order.
        Index(
            "uq_payments_one_active_per_order",
            "order_id",
            unique=True,
            postgresql_where=text("status IN ('pending', 'waiting_for_capture', 'succeeded')"),
        ),
        CheckConstraint("amount > 0", name="amount_positive"),
        CheckConstraint("refunded_amount >= 0 AND refunded_amount <= amount", name="refunded_range"),
        enum_check("status", TransactionStatus),
    )

    order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("orders.id", ondelete="RESTRICT"), index=True)
    provider: Mapped[str] = mapped_column(String(40))
    provider_payment_id: Mapped[str | None] = mapped_column(String(100))
    idempotency_key: Mapped[str] = mapped_column(String(64), unique=True)
    amount: Mapped[int] = mapped_column(Integer)
    currency: Mapped[str] = mapped_column(String(3))
    status: Mapped[str] = enum_column(TransactionStatus, default=TransactionStatus.pending)
    refunded_amount: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    confirmation_url: Mapped[str | None] = mapped_column(String(1000))
    failure_reason: Mapped[str | None] = mapped_column(String(300))
    captured_at: Mapped[datetime | None]
    raw: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")


class PaymentEvent(UUIDPk, Base):
    """Every webhook/notification received. (provider, dedupe_key) is unique → idempotent processing."""

    __tablename__ = "payment_events"
    __table_args__ = (UniqueConstraint("provider", "dedupe_key", name="uq_payment_events_dedupe"),)

    provider: Mapped[str] = mapped_column(String(40))
    dedupe_key: Mapped[str] = mapped_column(String(200))
    event_type: Mapped[str] = mapped_column(String(80))
    provider_payment_id: Mapped[str | None] = mapped_column(String(100), index=True)
    payment_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("payments.id", ondelete="SET NULL"))
    payload: Mapped[dict] = mapped_column(JSONB)
    processing_result: Mapped[str | None] = mapped_column(String(40))
    error: Mapped[str | None] = mapped_column(String(500))
    received_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)
    processed_at: Mapped[datetime | None]


class Refund(UUIDPk, Timestamps, Base):
    __tablename__ = "refunds"
    __table_args__ = (
        CheckConstraint("amount > 0", name="amount_positive"),
        enum_check("status", RefundStatus),
        Index("ix_refunds_order_id", "order_id"),
    )

    order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("orders.id", ondelete="RESTRICT"))
    payment_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("payments.id", ondelete="RESTRICT"))
    return_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("returns.id", ondelete="SET NULL"))
    provider: Mapped[str] = mapped_column(String(40))
    provider_refund_id: Mapped[str | None] = mapped_column(String(100))
    idempotency_key: Mapped[str] = mapped_column(String(100), unique=True)
    amount: Mapped[int] = mapped_column(Integer)
    currency: Mapped[str] = mapped_column(String(3))
    status: Mapped[str] = enum_column(RefundStatus, default=RefundStatus.pending)
    is_manual: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    reason: Mapped[str] = mapped_column(String(300), default="", server_default="")
    failure_reason: Mapped[str | None] = mapped_column(String(300))
    requested_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    completed_at: Mapped[datetime | None]
    raw: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")


class FiscalReceipt(UUIDPk, Timestamps, Base):
    """Cash receipt data for 54-ФЗ. Contains marking codes → admin-only."""

    __tablename__ = "fiscal_receipts"
    __table_args__ = (enum_check("type", ReceiptType), enum_check("status", ReceiptStatus))

    order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("orders.id", ondelete="RESTRICT"), index=True)
    payment_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("payments.id", ondelete="SET NULL"))
    refund_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("refunds.id", ondelete="SET NULL"))
    type: Mapped[str] = enum_column(ReceiptType)
    status: Mapped[str] = enum_column(ReceiptStatus, default=ReceiptStatus.pending)
    provider: Mapped[str] = mapped_column(String(40))
    external_id: Mapped[str | None] = mapped_column(String(100))
    payload: Mapped[dict] = mapped_column(JSONB)
    error: Mapped[str | None] = mapped_column(String(500))
