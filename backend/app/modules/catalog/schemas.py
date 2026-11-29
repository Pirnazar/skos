"""Public catalog DTOs — field-for-field compatible with frontend/src/infrastructure/api/dto/schemas.ts."""

from __future__ import annotations

from datetime import datetime

from pydantic import Field

from app.core.schemas import CamelModel, Money, OmitNoneModel


class ImageOut(CamelModel):
    url: str
    alt: str = ""
    width: int
    height: int
    is_demo: bool = False
    thumb_url: str | None = None
    color_id: str | None = Field(None, description="Фото относится к конкретному цвету")


class ColorOut(CamelModel):
    id: str
    name: str
    hex: str


class SizeOut(OmitNoneModel):
    id: str
    label: str
    group: str | None = None


class VariantOut(CamelModel):
    id: str
    sku: str
    color_id: str
    size_id: str
    price: Money | None = Field(description="null — цены для рынка нет, товар не продаётся")
    compare_at_price: Money | None = None
    available: int = Field(ge=0, description="Доступно к заказу = остаток − резерв")


class CategoryRef(CamelModel):
    id: str
    slug: str
    name: str


class NamedRef(CamelModel):
    id: str
    name: str


class CollectionRef(CamelModel):
    slug: str
    name: str


class ProductSummaryOut(CamelModel):
    id: str
    slug: str
    name: str
    category: CategoryRef
    images: list[ImageOut]
    colors: list[ColorOut]
    sizes: list[SizeOut]
    variants: list[VariantOut]
    is_new: bool
    is_bestseller: bool = False
    is_featured: bool = False
    tone: str | None = None


class SpecOut(CamelModel):
    label: str
    value: str


class SizeChartRow(CamelModel):
    size_id: str
    values: list[str]


class SizeChartOut(CamelModel):
    columns: list[str]
    rows: list[SizeChartRow]
    note: str | None = None


class SeoOut(CamelModel):
    title: str | None = None
    description: str | None = None


class ProductOut(ProductSummaryOut):
    sku: str
    short_description: str = ""
    description: str = ""
    type: NamedRef
    material: NamedRef
    composition: str | None = None
    care: str | None = None
    specs: list[SpecOut]
    size_chart: SizeChartOut | None = None
    collections: list[CollectionRef] = []
    seo: SeoOut = SeoOut()
    created_at: datetime


class FacetOption(OmitNoneModel):
    value: str
    label: str
    count: int
    hex: str | None = None
    group: str | None = None


class PriceRange(CamelModel):
    min: Money
    max: Money


class Facets(CamelModel):
    categories: list[FacetOption]
    sizes: list[FacetOption]
    colors: list[FacetOption]
    materials: list[FacetOption]
    price: PriceRange | None = None


class ProductListOut(CamelModel):
    items: list[ProductSummaryOut]
    page: int
    page_size: int
    total: int
    facets: Facets


class CategoryImage(CamelModel):
    url: str
    alt: str = ""
    is_demo: bool = False


class CategoryOut(CamelModel):
    id: str
    slug: str
    name: str
    description: str = ""
    parent_id: str | None = None
    product_count: int
    image: CategoryImage | None = None
    tone: str | None = None
    seo: SeoOut = SeoOut()


class CollectionOut(CamelModel):
    id: str
    slug: str
    name: str
    description: str = ""
    image: CategoryImage | None = None
    is_featured: bool = False
    product_count: int = 0
    seo: SeoOut = SeoOut()


class CategorySuggestion(CamelModel):
    slug: str
    name: str
    count: int


class SearchSuggestionsOut(CamelModel):
    query: str
    products: list[ProductSummaryOut]
    categories: list[CategorySuggestion]
    total: int
