"""Virtual wardrobe entities.

Customer photos and try-on results are personal data: they live only in the private bucket, belong to one user,
expire by ``retention_days`` and are deleted on request, on consent withdrawal and by the retention job.
Prices, stock and names are never copied here — looks reference catalog variants by ID.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import Boolean, ForeignKey, Index, Integer, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, Timestamps, UUIDPk, utcnow
from app.db.types import enum_check, enum_column


class WardrobeRole(StrEnum):
    tops = "tops"
    bottoms = "bottoms"
    outerwear = "outerwear"
    sets = "sets"  # suits and tracksuits: occupy the top and bottom slots at once


class TryOnAssetKind(StrEnum):
    original = "original"  # customer photo
    result = "result"  # generated image


class TryOnStatus(StrEnum):
    pending = "pending"
    processing = "processing"
    completed = "completed"
    failed = "failed"
    expired = "expired"  # files removed by the retention job
    deleted = "deleted"  # files removed by the customer


class WardrobeLook(UUIDPk, Timestamps, Base):
    __tablename__ = "wardrobe_looks"
    __table_args__ = (
        UniqueConstraint("user_id", "client_ref", name="uq_wardrobe_looks_user_client_ref"),
        Index("ix_wardrobe_looks_user_id_created", "user_id", "created_at"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(80))
    preview_asset_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("try_on_assets.id", ondelete="SET NULL"))
    # Local ID of a look saved by a guest; makes the sync after sign-in idempotent.
    client_ref: Mapped[str | None] = mapped_column(String(64))

    items: Mapped[list[WardrobeLookItem]] = relationship(
        lazy="selectin", cascade="all, delete-orphan", order_by="WardrobeLookItem.sort_order"
    )


class WardrobeLookItem(Base):
    __tablename__ = "wardrobe_look_items"
    __table_args__ = (enum_check("role", WardrobeRole), Index("ix_wardrobe_look_items_variant_id", "variant_id"))

    look_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("wardrobe_looks.id", ondelete="CASCADE"), primary_key=True)
    role: Mapped[str] = mapped_column(String(16), primary_key=True)
    variant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("product_variants.id", ondelete="CASCADE"))
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")


class TryOnAsset(UUIDPk, Base):
    """Metadata of a private file. The binary is in the private bucket, never in PostgreSQL."""

    __tablename__ = "try_on_assets"
    __table_args__ = (
        enum_check("kind", TryOnAssetKind),
        Index("ix_try_on_assets_user_id", "user_id"),
        Index("ix_try_on_assets_expires_at", "expires_at"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    kind: Mapped[str] = enum_column(TryOnAssetKind)
    storage_key: Mapped[str] = mapped_column(String(300), unique=True)
    content_type: Mapped[str] = mapped_column(String(64))
    width: Mapped[int] = mapped_column(Integer)
    height: Mapped[int] = mapped_column(Integer)
    size_bytes: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)
    expires_at: Mapped[datetime]


class TryOnJob(UUIDPk, Base):
    __tablename__ = "try_on_jobs"
    __table_args__ = (
        enum_check("status", TryOnStatus),
        enum_check("role", WardrobeRole),
        UniqueConstraint("user_id", "idempotency_key", name="uq_try_on_jobs_user_idempotency_key"),
        Index("ix_try_on_jobs_user_id_created", "user_id", "created_at"),
        Index("ix_try_on_jobs_status", "status"),
        Index("ix_try_on_jobs_ip_key_created", "ip_key", "created_at"),
        Index("ix_try_on_jobs_expires_at", "expires_at"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    provider: Mapped[str] = mapped_column(String(20))
    model_name: Mapped[str] = mapped_column(String(40))
    status: Mapped[str] = enum_column(TryOnStatus, default=TryOnStatus.pending)
    variant_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("product_variants.id", ondelete="SET NULL"))
    role: Mapped[str] = mapped_column(String(16))
    # Category sent to the provider (tops | bottoms | one-pieces | auto); outerwear is sent as tops.
    category: Mapped[str] = mapped_column(String(16))
    original_asset_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("try_on_assets.id", ondelete="SET NULL"))
    result_asset_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("try_on_assets.id", ondelete="SET NULL"))
    provider_job_id: Mapped[str | None] = mapped_column(String(100))
    error_code: Mapped[str | None] = mapped_column(String(60))
    attempts: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    credits_used: Mapped[int | None] = mapped_column(Integer)
    # Failures that are not the customer's fault (provider down, timeout) do not consume the daily quota.
    quota_refunded: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    # HMAC of the client IP (never the raw address) — only for the per-IP quota.
    ip_key: Mapped[str | None] = mapped_column(String(64))
    idempotency_key: Mapped[str] = mapped_column(String(100))
    request_fingerprint: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)
    started_at: Mapped[datetime | None]
    finished_at: Mapped[datetime | None]
    expires_at: Mapped[datetime]

    variant = relationship("ProductVariant", lazy="joined")


class TryOnConsent(UUIDPk, Base):
    """Separate, versioned consent to send the customer's photo to the external AI provider."""

    __tablename__ = "try_on_consents"
    __table_args__ = (Index("ix_try_on_consents_user_id", "user_id"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    terms_version: Mapped[str] = mapped_column(String(20))
    granted_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)
    revoked_at: Mapped[datetime | None]
    user_agent: Mapped[str | None] = mapped_column(String(300))
