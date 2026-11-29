from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import Boolean, ForeignKey, Index, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, Timestamps, UUIDPk, utcnow
from app.db.types import enum_check, enum_column


class PageStatus(StrEnum):
    draft = "draft"
    placeholder = "placeholder"  # structure only — must not be presented as the store's actual rules
    published = "published"


class HomeBlockType(StrEnum):
    hero = "hero"
    categories = "categories"
    product_carousel = "product_carousel"
    featured_collection = "featured_collection"
    promo = "promo"
    about = "about"
    text = "text"


class Banner(UUIDPk, Timestamps, Base):
    __tablename__ = "banners"
    __table_args__ = (Index("ix_banners_placement", "placement", "sort_order"),)

    placement: Mapped[str] = mapped_column(String(40))  # home_hero | home_promo | catalog_top | ...
    title: Mapped[str] = mapped_column(String(200))
    subtitle: Mapped[str] = mapped_column(String(400), default="", server_default="")
    cta_label: Mapped[str | None] = mapped_column(String(60))
    link_url: Mapped[str | None] = mapped_column(String(500))
    image_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("media_files.id", ondelete="SET NULL"))
    mobile_image_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("media_files.id", ondelete="SET NULL"))
    translations: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    is_published: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    starts_at: Mapped[datetime | None]
    ends_at: Mapped[datetime | None]

    image = relationship("MediaFile", foreign_keys=[image_id], lazy="joined")
    mobile_image = relationship("MediaFile", foreign_keys=[mobile_image_id], lazy="joined")


class HomeBlock(UUIDPk, Timestamps, Base):
    """Ordered blocks of the home page. ``settings`` depends on type, e.g.
    product_carousel: {"source": "new" | "popular" | "collection", "collection": "summer", "limit": 8}."""

    __tablename__ = "home_blocks"
    __table_args__ = (enum_check("type", HomeBlockType),)

    type: Mapped[str] = enum_column(HomeBlockType)
    title: Mapped[str] = mapped_column(String(200), default="", server_default="")
    subtitle: Mapped[str] = mapped_column(String(500), default="", server_default="")
    translations: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
    image_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("media_files.id", ondelete="SET NULL"))
    settings: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    is_published: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")

    image = relationship("MediaFile", lazy="joined")


class ContentPage(UUIDPk, Timestamps, Base):
    """Static pages (about, delivery, returns, privacy...). ``sections`` = [{"heading": str?, "paragraphs": [str]}]."""

    __tablename__ = "content_pages"
    __table_args__ = (enum_check("status", PageStatus),)

    slug: Mapped[str] = mapped_column(String(120), unique=True)
    title: Mapped[str] = mapped_column(String(200))
    intro: Mapped[str | None] = mapped_column(Text)
    sections: Mapped[list] = mapped_column(JSONB, default=list, server_default="[]")
    translations: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
    status: Mapped[str] = enum_column(PageStatus, default=PageStatus.draft)
    show_seller_details: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    seo_title: Mapped[str | None] = mapped_column(String(200))
    seo_description: Mapped[str | None] = mapped_column(String(400))
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    published_at: Mapped[datetime | None]


class FaqItem(UUIDPk, Timestamps, Base):
    __tablename__ = "faq_items"

    group: Mapped[str] = mapped_column(String(60), default="general", server_default="general")
    question: Mapped[str] = mapped_column(String(300))
    answer: Mapped[str] = mapped_column(Text)
    translations: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    is_published: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")


class StoreSetting(Base):
    """Key/value store settings validated by typed schemas (see content/settings_schemas.py)."""

    __tablename__ = "store_settings"

    key: Mapped[str] = mapped_column(String(60), primary_key=True)
    value: Mapped[dict] = mapped_column(JSONB)
    is_public: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    updated_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow, onupdate=utcnow)
