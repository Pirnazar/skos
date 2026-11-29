from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, ForeignKey, Index, Integer, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, Timestamps, UUIDPk, utcnow


class Cart(UUIDPk, Timestamps, Base):
    """Server-side cart. Guests are identified by an unguessable token (only its SHA-256 is stored);
    customers by user_id (one cart per user)."""

    __tablename__ = "carts"
    __table_args__ = (
        CheckConstraint("(user_id IS NOT NULL) OR (token_hash IS NOT NULL)", name="owner_present"),
        Index("ix_carts_expires_at", "expires_at"),
    )

    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)
    token_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    market: Mapped[str] = mapped_column(String(2))
    promo_code: Mapped[str | None] = mapped_column(String(40))
    expires_at: Mapped[datetime | None]

    items: Mapped[list[CartItem]] = relationship(
        lazy="selectin", cascade="all, delete-orphan", order_by="CartItem.created_at"
    )


class CartItem(UUIDPk, Base):
    __tablename__ = "cart_items"
    __table_args__ = (
        UniqueConstraint("cart_id", "variant_id", name="uq_cart_items_cart_variant"),
        CheckConstraint("quantity > 0 AND quantity <= 99", name="quantity_range"),
    )

    cart_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("carts.id", ondelete="CASCADE"))
    variant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("product_variants.id", ondelete="CASCADE"))
    quantity: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)
