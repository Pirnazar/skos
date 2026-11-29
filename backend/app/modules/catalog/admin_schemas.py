"""Admin catalog DTOs (internal fields allowed, but still no secrets)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import Field, field_validator

from app.core.schemas import CamelModel
from app.core.text import CODE_RE, SLUG_RE

Currency = Literal["RUB", "TMT"]
Translations = dict[str, dict[str, str]]


class PriceIn(CamelModel):
    currency: Currency
    amount: int = Field(ge=0, description="Минорные единицы (копейки)")
    compare_at_amount: int | None = Field(None, ge=0, description="Старая цена (зачёркнутая)")

    @field_validator("compare_at_amount")
    @classmethod
    def _gt_amount(cls, value: int | None, info):  # type: ignore[no-untyped-def]
        if value is not None and value <= info.data.get("amount", 0):
            raise ValueError("compareAtMustExceedAmount")
        return value


class PriceOut(CamelModel):
    currency: str
    amount: int
    compare_at_amount: int | None = None


class VariantIn(CamelModel):
    color_code: str = Field(max_length=40)
    size_code: str = Field(max_length=20)
    sku: str | None = Field(None, max_length=64, pattern=CODE_RE)
    barcode: str | None = Field(None, max_length=32)
    prices: list[PriceIn] = []
    initial_stock: int = Field(0, ge=0, le=100_000)
    weight_grams: int | None = Field(None, ge=0)


class VariantUpdate(CamelModel):
    sku: str | None = Field(None, max_length=64, pattern=CODE_RE)
    barcode: str | None = Field(None, max_length=32)
    status: Literal["active", "disabled"] | None = None
    prices: list[PriceIn] | None = None
    weight_grams: int | None = Field(None, ge=0)
    sort_order: int | None = None


class VariantGenerate(CamelModel):
    color_codes: list[str] = Field(min_length=1, max_length=30)
    size_codes: list[str] = Field(min_length=1, max_length=30)
    initial_stock: int = Field(0, ge=0, le=100_000)


class VariantAdminOut(CamelModel):
    id: uuid.UUID
    sku: str
    color_code: str
    color_name: str
    size_code: str
    size_label: str
    barcode: str | None
    status: str
    prices: list[PriceOut]
    on_hand: int
    reserved: int
    available: int


class ImageAdminOut(CamelModel):
    id: uuid.UUID
    media_id: uuid.UUID
    url: str
    thumb_url: str
    width: int
    height: int
    alt: str
    color_code: str | None
    sort_order: int
    is_primary: bool
    is_demo: bool


class ImageAttach(CamelModel):
    media_id: uuid.UUID
    alt: str = Field("", max_length=250)
    color_code: str | None = None
    is_primary: bool = False


class ImageUpdate(CamelModel):
    alt: str | None = Field(None, max_length=250)
    color_code: str | None = None
    is_primary: bool | None = None
    sort_order: int | None = None
    translations: Translations | None = None


class ImageReorder(CamelModel):
    image_ids: list[uuid.UUID] = Field(min_length=1)


class ProductBase(CamelModel):
    name: str | None = Field(None, min_length=2, max_length=200)
    slug: str | None = Field(None, max_length=160, pattern=SLUG_RE)
    sku: str | None = Field(None, max_length=64, pattern=CODE_RE)
    short_description: str | None = Field(None, max_length=500)
    description: str | None = Field(None, max_length=20_000)
    translations: Translations | None = None
    category_id: uuid.UUID | None = None
    product_type_code: str | None = None
    material_code: str | None = None
    size_guide_id: uuid.UUID | None = None
    composition: str | None = Field(None, max_length=500)
    care: str | None = Field(None, max_length=2000)
    fit: str | None = Field(None, max_length=60)
    country_of_origin: str | None = Field(None, max_length=60)
    attributes: dict | None = None
    keywords: str | None = Field(None, max_length=400, description="Доп. слова для поиска")
    tone: str | None = Field(None, pattern=r"^#[0-9A-Fa-f]{6}$")
    is_new: bool | None = None
    is_bestseller: bool | None = None
    is_featured: bool | None = None
    popularity: int | None = Field(None, ge=0, le=1_000_000)
    requires_marking: bool | None = None
    tnved_code: str | None = Field(None, max_length=20)
    vat_code: Literal["none", "vat0", "vat5", "vat7", "vat10", "vat20"] | None = None
    seo_title: str | None = Field(None, max_length=200)
    seo_description: str | None = Field(None, max_length=400)
    collection_ids: list[uuid.UUID] | None = None


class ProductCreate(ProductBase):
    name: str = Field(min_length=2, max_length=200)
    sku: str = Field(max_length=64, pattern=CODE_RE)
    category_id: uuid.UUID
    prices: list[PriceIn] = []
    variants: list[VariantIn] = []

    model_config = {
        "json_schema_extra": {
            "examples": [
                {
                    "name": "Футболка базовая",
                    "sku": "SK-TS-001",
                    "categoryId": "4b0b5d6e-0000-4000-8000-000000000001",
                    "materialCode": "cotton",
                    "prices": [{"currency": "RUB", "amount": 199000}],
                    "variants": [
                        {"colorCode": "black", "sizeCode": "M", "initialStock": 10},
                        {"colorCode": "black", "sizeCode": "L", "initialStock": 8},
                    ],
                }
            ]
        }
    }


class ProductUpdate(ProductBase):
    pass


class ProductAdminOut(CamelModel):
    id: uuid.UUID
    slug: str
    sku: str
    name: str
    short_description: str
    description: str
    translations: dict
    status: str
    category_id: uuid.UUID
    category_name: str
    product_type_code: str | None
    material_code: str | None
    size_guide_id: uuid.UUID | None
    composition: str | None
    care: str | None
    fit: str | None
    country_of_origin: str | None
    attributes: dict
    tone: str | None
    is_new: bool
    is_bestseller: bool
    is_featured: bool
    popularity: int
    requires_marking: bool
    tnved_code: str | None
    vat_code: str
    seo_title: str | None
    seo_description: str | None
    is_demo: bool
    prices: list[PriceOut]
    collection_ids: list[uuid.UUID]
    variants: list[VariantAdminOut]
    images: list[ImageAdminOut]
    total_available: int
    created_at: datetime
    updated_at: datetime
    published_at: datetime | None


class ProductListItem(CamelModel):
    id: uuid.UUID
    slug: str
    sku: str
    name: str
    status: str
    category_name: str
    price: PriceOut | None
    variant_count: int
    total_available: int
    image_url: str | None
    is_new: bool
    is_bestseller: bool
    is_featured: bool
    updated_at: datetime


class BulkAction(CamelModel):
    product_ids: list[uuid.UUID] = Field(min_length=1, max_length=500)
    action: Literal["publish", "hide", "archive", "set_flags", "set_category", "adjust_prices"]
    is_new: bool | None = None
    is_bestseller: bool | None = None
    is_featured: bool | None = None
    category_id: uuid.UUID | None = None
    currency: Currency | None = None
    percent: int | None = Field(None, ge=-90, le=500, description="Изменение цены в процентах")


class BulkResult(CamelModel):
    updated: int
    errors: dict[str, str] = {}


class ImportReport(CamelModel):
    dry_run: bool
    rows: int
    products_created: int
    products_updated: int
    variants_created: int
    variants_updated: int
    errors: list[dict]


# ── Categories / collections ─────────────────────────────────────────────────


class CategoryIn(CamelModel):
    name: str = Field(min_length=1, max_length=120)
    slug: str | None = Field(None, max_length=120, pattern=SLUG_RE)
    description: str = Field("", max_length=5000)
    translations: Translations = {}
    parent_id: uuid.UUID | None = None
    image_id: uuid.UUID | None = None
    tone: str | None = Field(None, pattern=r"^#[0-9A-Fa-f]{6}$")
    sort_order: int = 0
    is_published: bool = True
    seo_title: str | None = Field(None, max_length=200)
    seo_description: str | None = Field(None, max_length=400)


class CategoryUpdate(CamelModel):
    name: str | None = Field(None, min_length=1, max_length=120)
    slug: str | None = Field(None, max_length=120, pattern=SLUG_RE)
    description: str | None = Field(None, max_length=5000)
    translations: Translations | None = None
    parent_id: uuid.UUID | None = None
    image_id: uuid.UUID | None = None
    tone: str | None = Field(None, pattern=r"^#[0-9A-Fa-f]{6}$")
    sort_order: int | None = None
    is_published: bool | None = None
    seo_title: str | None = Field(None, max_length=200)
    seo_description: str | None = Field(None, max_length=400)


class CategoryAdminOut(CamelModel):
    id: uuid.UUID
    slug: str
    name: str
    description: str
    translations: dict
    parent_id: uuid.UUID | None
    image_id: uuid.UUID | None
    tone: str | None
    sort_order: int
    is_published: bool
    seo_title: str | None
    seo_description: str | None


class CollectionIn(CamelModel):
    name: str = Field(min_length=1, max_length=120)
    slug: str | None = Field(None, max_length=120, pattern=SLUG_RE)
    description: str = Field("", max_length=5000)
    translations: Translations = {}
    image_id: uuid.UUID | None = None
    sort_order: int = 0
    is_published: bool = True
    is_featured: bool = False
    seo_title: str | None = Field(None, max_length=200)
    seo_description: str | None = Field(None, max_length=400)


class CollectionUpdate(CamelModel):
    name: str | None = Field(None, min_length=1, max_length=120)
    slug: str | None = Field(None, max_length=120, pattern=SLUG_RE)
    description: str | None = Field(None, max_length=5000)
    translations: Translations | None = None
    image_id: uuid.UUID | None = None
    sort_order: int | None = None
    is_published: bool | None = None
    is_featured: bool | None = None
    seo_title: str | None = Field(None, max_length=200)
    seo_description: str | None = Field(None, max_length=400)


class CollectionAdminOut(CamelModel):
    id: uuid.UUID
    slug: str
    name: str
    description: str
    translations: dict
    image_id: uuid.UUID | None
    sort_order: int
    is_published: bool
    is_featured: bool
    seo_title: str | None
    seo_description: str | None


class CollectionProducts(CamelModel):
    product_ids: list[uuid.UUID] = Field(max_length=1000)


# ── Dictionaries ─────────────────────────────────────────────────────────────


class ColorIn(CamelModel):
    code: str = Field(max_length=40, pattern=r"^[a-z0-9_-]+$")
    name: str = Field(max_length=60)
    hex: str = Field(pattern=r"^#[0-9A-Fa-f]{6}$")
    sku_code: str = Field(max_length=8, pattern=r"^[A-Z0-9]+$")
    translations: Translations = {}
    sort_order: int = 0


class ColorUpdate(CamelModel):
    name: str | None = Field(None, max_length=60)
    hex: str | None = Field(None, pattern=r"^#[0-9A-Fa-f]{6}$")
    sku_code: str | None = Field(None, max_length=8, pattern=r"^[A-Z0-9]+$")
    translations: Translations | None = None
    sort_order: int | None = None


class ColorOut(CamelModel):
    id: uuid.UUID
    code: str
    name: str
    hex: str
    sku_code: str
    translations: dict
    sort_order: int


class SizeIn(CamelModel):
    code: str = Field(max_length=20, pattern=r"^[A-Za-z0-9_-]+$")
    label: str = Field(max_length=40)
    group: Literal["top", "suit", "jeans", "belt", "one", "shoes"] = "top"
    translations: Translations = {}
    sort_order: int = 0


class SizeUpdate(CamelModel):
    label: str | None = Field(None, max_length=40)
    group: Literal["top", "suit", "jeans", "belt", "one", "shoes"] | None = None
    translations: Translations | None = None
    sort_order: int | None = None


class SizeOut(CamelModel):
    id: uuid.UUID
    code: str
    label: str
    group: str
    translations: dict
    sort_order: int


class NamedIn(CamelModel):
    code: str = Field(max_length=40, pattern=r"^[a-z0-9_-]+$")
    name: str = Field(max_length=60)
    translations: Translations = {}


class NamedUpdate(CamelModel):
    name: str | None = Field(None, max_length=60)
    translations: Translations | None = None


class NamedOut(CamelModel):
    id: uuid.UUID
    code: str
    name: str
    translations: dict


class SizeGuideIn(CamelModel):
    name: str = Field(max_length=120)
    columns: dict[str, list[str]] = Field(description='{"ru": ["Размер", "Грудь, см"], "tk": [...]}')
    rows: list[dict] = Field(description='[{"sizeCode": "M", "values": ["96–100"]}]')
    note: str | None = Field(None, max_length=1000)
    translations: Translations = {}


class SizeGuideUpdate(CamelModel):
    name: str | None = Field(None, max_length=120)
    columns: dict[str, list[str]] | None = None
    rows: list[dict] | None = None
    note: str | None = Field(None, max_length=1000)
    translations: Translations | None = None


class SizeGuideOut(CamelModel):
    id: uuid.UUID
    name: str
    columns: dict
    rows: list
    note: str | None
    translations: dict
