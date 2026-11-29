from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import Boolean, CheckConstraint, ForeignKey, Index, Integer, String, func, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, Timestamps, UUIDPk, utcnow
from app.db.types import enum_check, enum_column


class DiscountKind(StrEnum):
    percent = "percent"
    fixed = "fixed"


class PromotionScope(StrEnum):
    all = "all"
    categories = "categories"
    products = "products"


class RedemptionStatus(StrEnum):
    active = "active"
    cancelled = "cancelled"


class Promotion(UUIDPk, Timestamps, Base):
    __tablename__ = "promotions"
    __table_args__ = (
        Index("uq_promotions_code_upper", func.upper(text("code")), unique=True),
        enum_check("kind", DiscountKind),
        enum_check("scope", PromotionScope),
        CheckConstraint(
            "(kind = 'percent' AND value BETWEEN 1 AND 100) OR (kind = 'fixed' AND value > 0 AND currency IS NOT NULL)",
            name="value_valid",
        ),
        CheckConstraint("usage_limit IS NULL OR usage_count <= usage_limit", name="usage_within_limit"),
        CheckConstraint("usage_count >= 0", name="usage_non_negative"),
    )

    code: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(String(500), default="", server_default="")
    kind: Mapped[str] = enum_column(DiscountKind)
    value: Mapped[int] = mapped_column(Integer)  # percent (1..100) or fixed amount in minor units
    currency: Mapped[str | None] = mapped_column(String(3))  # required for fixed / min order amount
    min_order_amount: Mapped[int | None] = mapped_column(Integer)
    max_discount_amount: Mapped[int | None] = mapped_column(Integer)
    scope: Mapped[str] = enum_column(PromotionScope, default=PromotionScope.all)
    usage_limit: Mapped[int | None] = mapped_column(Integer)
    usage_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    per_customer_limit: Mapped[int | None] = mapped_column(Integer, default=1)
    starts_at: Mapped[datetime | None]
    ends_at: Mapped[datetime | None]
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")

    category_links: Mapped[list[PromotionCategory]] = relationship(lazy="selectin", cascade="all, delete-orphan")
    product_links: Mapped[list[PromotionProduct]] = relationship(lazy="selectin", cascade="all, delete-orphan")

    @property
    def category_ids(self) -> list[uuid.UUID]:
        return [link.category_id for link in self.category_links]

    @property
    def product_ids(self) -> list[uuid.UUID]:
        return [link.product_id for link in self.product_links]


class PromotionCategory(Base):
    __tablename__ = "promotion_categories"

    promotion_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("promotions.id", ondelete="CASCADE"), primary_key=True)
    category_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("categories.id", ondelete="CASCADE"), primary_key=True)


class PromotionProduct(Base):
    __tablename__ = "promotion_products"

    promotion_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("promotions.id", ondelete="CASCADE"), primary_key=True)
    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), primary_key=True)


class PromotionRedemption(UUIDPk, Base):
    __tablename__ = "promotion_redemptions"
    __table_args__ = (
        Index("ix_promotion_redemptions_promotion_customer", "promotion_id", "customer_key"),
        enum_check("status", RedemptionStatus),
    )

    promotion_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("promotions.id", ondelete="RESTRICT"))
    order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), unique=True)
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    # Hash of the normalized email/phone/user id: enforces "once per customer" for guests too, without raw PII.
    customer_key: Mapped[str] = mapped_column(String(64))
    discount_amount: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = enum_column(RedemptionStatus, default=RedemptionStatus.active)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)
