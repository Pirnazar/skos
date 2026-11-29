from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Computed,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB, TSVECTOR
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, Timestamps, UUIDPk
from app.db.types import enum_check, enum_column


class ProductStatus(StrEnum):
    draft = "draft"
    published = "published"
    hidden = "hidden"
    archived = "archived"


class VariantStatus(StrEnum):
    active = "active"
    disabled = "disabled"


class VatCode(StrEnum):
    """VAT rates for fiscal receipts (54-ФЗ). Actual rate depends on the seller's tax regime."""

    none = "none"
    vat0 = "vat0"
    vat5 = "vat5"
    vat7 = "vat7"
    vat10 = "vat10"
    vat20 = "vat20"


# Translatable entities keep the primary (ru) text in columns and other locales in
# ``translations = {"tk": {"name": "...", "description": "..."}}``.


class Category(UUIDPk, Timestamps, Base):
    __tablename__ = "categories"

    slug: Mapped[str] = mapped_column(String(120), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(Text, default="", server_default="")
    translations: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
    parent_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("categories.id", ondelete="SET NULL"))
    image_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("media_files.id", ondelete="SET NULL"))
    tone: Mapped[str | None] = mapped_column(String(7))
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    is_published: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    seo_title: Mapped[str | None] = mapped_column(String(200))
    seo_description: Mapped[str | None] = mapped_column(String(400))

    image = relationship("MediaFile", lazy="joined")


class Collection(UUIDPk, Timestamps, Base):
    __tablename__ = "collections"

    slug: Mapped[str] = mapped_column(String(120), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(Text, default="", server_default="")
    translations: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
    image_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("media_files.id", ondelete="SET NULL"))
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    is_published: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    is_featured: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    seo_title: Mapped[str | None] = mapped_column(String(200))
    seo_description: Mapped[str | None] = mapped_column(String(400))

    image = relationship("MediaFile", lazy="joined")


class ProductCollection(Base):
    __tablename__ = "product_collections"
    __table_args__ = (Index("ix_product_collections_collection_id", "collection_id"),)

    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), primary_key=True)
    collection_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("collections.id", ondelete="CASCADE"), primary_key=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")


class Color(UUIDPk, Base):
    __tablename__ = "colors"
    __table_args__ = (CheckConstraint("hex ~ '^#[0-9A-Fa-f]{6}$'", name="hex_format"),)

    code: Mapped[str] = mapped_column(String(40), unique=True)  # public id, e.g. "black"
    name: Mapped[str] = mapped_column(String(60))
    hex: Mapped[str] = mapped_column(String(7))
    sku_code: Mapped[str] = mapped_column(String(8))  # used to build variant SKUs, e.g. "BLK"
    translations: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")


class Size(UUIDPk, Base):
    __tablename__ = "sizes"

    code: Mapped[str] = mapped_column(String(20), unique=True)  # public id, e.g. "M", "48", "one"
    label: Mapped[str] = mapped_column(String(40))
    group: Mapped[str] = mapped_column(String(20), default="top", server_default="top")  # top|suit|jeans|belt|one
    translations: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")


class Material(UUIDPk, Base):
    __tablename__ = "materials"

    code: Mapped[str] = mapped_column(String(40), unique=True)
    name: Mapped[str] = mapped_column(String(60))
    translations: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")


class ProductType(UUIDPk, Base):
    __tablename__ = "product_types"

    code: Mapped[str] = mapped_column(String(40), unique=True)
    name: Mapped[str] = mapped_column(String(60))
    translations: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")


class SizeGuide(UUIDPk, Timestamps, Base):
    __tablename__ = "size_guides"

    name: Mapped[str] = mapped_column(String(120))
    # {"ru": ["Размер", "Грудь, см"], "tk": [...]}
    columns: Mapped[dict] = mapped_column(JSONB, default=dict)
    # [{"sizeCode": "M", "values": ["96–100", ...]}]
    rows: Mapped[list] = mapped_column(JSONB, default=list)
    note: Mapped[str | None] = mapped_column(Text)
    translations: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")


SEARCH_VECTOR_SQL = (
    "setweight(to_tsvector('russian', coalesce(name, '')), 'A') || "
    "setweight(to_tsvector('simple', coalesce(sku, '')), 'A') || "
    "setweight(to_tsvector('simple', coalesce(translations #>> '{tk,name}', '')), 'B') || "
    "setweight(to_tsvector('russian', coalesce(search_keywords, '')), 'B') || "
    "setweight(to_tsvector('russian', coalesce(short_description, '') || ' ' || coalesce(description, '')), 'C')"
)


class Product(UUIDPk, Timestamps, Base):
    __tablename__ = "products"
    __table_args__ = (
        enum_check("status", ProductStatus),
        enum_check("vat_code", VatCode),
        Index("ix_products_category_id", "category_id"),
        Index("ix_products_status", "status"),
        Index("ix_products_search_vector", "search_vector", postgresql_using="gin"),
        Index("ix_products_name_trgm", "name", postgresql_using="gin", postgresql_ops={"name": "gin_trgm_ops"}),
        Index("ix_products_sku_trgm", "sku", postgresql_using="gin", postgresql_ops={"sku": "gin_trgm_ops"}),
    )

    slug: Mapped[str] = mapped_column(String(160), unique=True)
    sku: Mapped[str] = mapped_column(String(64), unique=True)  # article / артикул
    name: Mapped[str] = mapped_column(String(200))
    short_description: Mapped[str] = mapped_column(String(500), default="", server_default="")
    description: Mapped[str] = mapped_column(Text, default="", server_default="")
    translations: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
    category_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("categories.id", ondelete="RESTRICT"))
    product_type_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("product_types.id", ondelete="SET NULL"))
    material_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("materials.id", ondelete="SET NULL"))
    size_guide_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("size_guides.id", ondelete="SET NULL"))
    composition: Mapped[str | None] = mapped_column(String(500))
    care: Mapped[str | None] = mapped_column(Text)
    fit: Mapped[str | None] = mapped_column(String(60))
    country_of_origin: Mapped[str | None] = mapped_column(String(60))
    # Extensible attributes for future facets: {"season": "summer", "neck": "polo"}.
    attributes: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
    search_keywords: Mapped[str] = mapped_column(String(500), default="", server_default="")
    tone: Mapped[str | None] = mapped_column(String(7))
    status: Mapped[str] = enum_column(ProductStatus, default=ProductStatus.draft)
    is_new: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    is_bestseller: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    is_featured: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    # Higher = shown first in "popular" sort. Admin-managed weight + sales-driven score.
    popularity: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # Mandatory labelling («Честный знак») — every unit needs a marking code before shipment.
    requires_marking: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    tnved_code: Mapped[str | None] = mapped_column(String(20))
    vat_code: Mapped[str] = enum_column(VatCode, default=VatCode.none)
    seo_title: Mapped[str | None] = mapped_column(String(200))
    seo_description: Mapped[str | None] = mapped_column(String(400))
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    published_at: Mapped[datetime | None]
    search_vector: Mapped[str | None] = mapped_column(TSVECTOR, Computed(SEARCH_VECTOR_SQL, persisted=True))

    category: Mapped[Category] = relationship(lazy="joined")
    product_type: Mapped[ProductType | None] = relationship(lazy="joined")
    material: Mapped[Material | None] = relationship(lazy="joined")
    size_guide: Mapped[SizeGuide | None] = relationship(lazy="select")
    prices: Mapped[list[ProductPrice]] = relationship(
        lazy="selectin", cascade="all, delete-orphan", back_populates="product"
    )
    variants: Mapped[list[ProductVariant]] = relationship(
        lazy="selectin", cascade="all, delete-orphan", back_populates="product", order_by="ProductVariant.sort_order"
    )
    images: Mapped[list[ProductImage]] = relationship(
        lazy="selectin", cascade="all, delete-orphan", order_by="ProductImage.sort_order"
    )
    collections: Mapped[list[Collection]] = relationship(secondary="product_collections", lazy="selectin")


class ProductPrice(Base):
    """Price per currency. ``amount`` is the selling price, ``compare_at_amount`` the old (crossed-out) price."""

    __tablename__ = "product_prices"
    __table_args__ = (
        CheckConstraint("amount >= 0", name="amount_non_negative"),
        CheckConstraint("compare_at_amount IS NULL OR compare_at_amount > amount", name="compare_at_gt_amount"),
    )

    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), primary_key=True)
    currency: Mapped[str] = mapped_column(String(3), primary_key=True)
    amount: Mapped[int] = mapped_column(Integer)
    compare_at_amount: Mapped[int | None] = mapped_column(Integer)

    product: Mapped[Product] = relationship(back_populates="prices")


class ProductVariant(UUIDPk, Timestamps, Base):
    __tablename__ = "product_variants"
    __table_args__ = (
        UniqueConstraint("product_id", "color_id", "size_id", name="uq_product_variants_combination"),
        enum_check("status", VariantStatus),
        Index("ix_product_variants_product_id", "product_id"),
    )

    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"))
    sku: Mapped[str] = mapped_column(String(64), unique=True)
    color_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("colors.id", ondelete="RESTRICT"))
    size_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("sizes.id", ondelete="RESTRICT"))
    barcode: Mapped[str | None] = mapped_column(String(32))  # GTIN/EAN — needed for marking codes
    status: Mapped[str] = enum_column(VariantStatus, default=VariantStatus.active)
    weight_grams: Mapped[int | None] = mapped_column(Integer)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")

    product: Mapped[Product] = relationship(back_populates="variants")
    color: Mapped[Color] = relationship(lazy="joined")
    size: Mapped[Size] = relationship(lazy="joined")
    prices: Mapped[list[VariantPrice]] = relationship(lazy="selectin", cascade="all, delete-orphan")


class VariantPrice(Base):
    """Optional per-variant price override (e.g. XXL costs more). Absent → product price is inherited."""

    __tablename__ = "variant_prices"
    __table_args__ = (
        CheckConstraint("amount >= 0", name="amount_non_negative"),
        CheckConstraint("compare_at_amount IS NULL OR compare_at_amount > amount", name="compare_at_gt_amount"),
    )

    variant_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("product_variants.id", ondelete="CASCADE"), primary_key=True
    )
    currency: Mapped[str] = mapped_column(String(3), primary_key=True)
    amount: Mapped[int] = mapped_column(Integer)
    compare_at_amount: Mapped[int | None] = mapped_column(Integer)


class ProductImage(UUIDPk, Base):
    __tablename__ = "product_images"
    __table_args__ = (Index("ix_product_images_product_id", "product_id"),)

    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"))
    media_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("media_files.id", ondelete="RESTRICT"))
    color_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("colors.id", ondelete="SET NULL"))
    alt: Mapped[str] = mapped_column(String(250), default="", server_default="")
    translations: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    is_primary: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")

    media = relationship("MediaFile", lazy="joined")
