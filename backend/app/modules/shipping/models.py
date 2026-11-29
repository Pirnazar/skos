from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import Boolean, CheckConstraint, ForeignKey, Index, Integer, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, Timestamps, UUIDPk, utcnow
from app.db.types import enum_check, enum_column


class ShipmentStatus(StrEnum):
    pending = "pending"
    created = "created"
    in_transit = "in_transit"
    ready_for_pickup = "ready_for_pickup"
    delivered = "delivered"
    returned_to_sender = "returned_to_sender"
    cancelled = "cancelled"


class ShippingMethod(UUIDPk, Timestamps, Base):
    """Delivery option per market. Prices are explicit tariffs set by the store — never invented.

    ``price_amount = NULL`` means "cost is calculated by the store after the order" (shippingIsFinal=false).
    """

    __tablename__ = "shipping_methods"
    __table_args__ = (
        UniqueConstraint("market", "code"),
        CheckConstraint("price_amount IS NULL OR price_amount >= 0", name="price_non_negative"),
    )

    code: Mapped[str] = mapped_column(String(40))
    market: Mapped[str] = mapped_column(String(2))
    provider: Mapped[str] = mapped_column(String(40))  # manual | pickup | cdek | russian_post | boxberry
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(String(500), default="", server_default="")
    translations: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
    requires_address: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    requires_pickup_point: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    price_amount: Mapped[int | None] = mapped_column(Integer)
    free_from_amount: Mapped[int | None] = mapped_column(Integer)
    # Per-region tariffs override: {"msk": 30000, "spb": 35000}
    region_prices: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
    allowed_regions: Mapped[list | None] = mapped_column(JSONB)  # null = all regions of the market
    eta_text: Mapped[str | None] = mapped_column(String(120))
    is_enabled: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    unavailable_reason: Mapped[str | None] = mapped_column(String(300))
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    settings: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")


class Shipment(UUIDPk, Timestamps, Base):
    __tablename__ = "shipments"
    __table_args__ = (enum_check("status", ShipmentStatus), Index("ix_shipments_order_id", "order_id"))

    order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"))
    provider: Mapped[str] = mapped_column(String(40))
    method_code: Mapped[str] = mapped_column(String(40))
    tracking_number: Mapped[str | None] = mapped_column(String(80), index=True)
    carrier_name: Mapped[str | None] = mapped_column(String(120))
    tracking_url: Mapped[str | None] = mapped_column(String(500))
    status: Mapped[str] = enum_column(ShipmentStatus, default=ShipmentStatus.pending)
    external_id: Mapped[str | None] = mapped_column(String(100))
    pickup_point_id: Mapped[str | None] = mapped_column(String(80))
    shipped_at: Mapped[datetime | None]
    delivered_at: Mapped[datetime | None]
    raw: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")


class ShipmentTrackingEvent(UUIDPk, Base):
    __tablename__ = "shipment_tracking_events"
    __table_args__ = (Index("ix_shipment_tracking_events_shipment", "shipment_id", "occurred_at"),)

    shipment_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("shipments.id", ondelete="CASCADE"))
    status: Mapped[str] = mapped_column(String(40))
    description: Mapped[str] = mapped_column(String(500), default="", server_default="")
    location: Mapped[str | None] = mapped_column(String(200))
    occurred_at: Mapped[datetime]
    source: Mapped[str] = mapped_column(String(20), default="manual")  # manual | provider
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)
    raw: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
