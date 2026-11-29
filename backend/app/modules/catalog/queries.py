"""Catalog filtering, sorting, search and facets in SQL (PostgreSQL FTS + pg_trgm; no Elasticsearch).

Semantics match the frontend reference engine (frontend/src/infrastructure/mock/catalog-engine.ts):
* colour and size filters apply to the SAME variant;
* a size filter (or ``in_stock``) only matches variants that are available;
* each facet group is counted with all other filters applied, except its own.
"""

from __future__ import annotations

import re
import uuid
from dataclasses import dataclass, field
from typing import Literal

from sqlalchemy import ColumnElement, Select, and_, distinct, exists, func, literal, or_, select
from sqlalchemy.orm import aliased

from app.modules.catalog.models import (
    Category,
    Collection,
    Color,
    Material,
    Product,
    ProductCollection,
    ProductPrice,
    ProductStatus,
    ProductVariant,
    Size,
    VariantPrice,
    VariantStatus,
)
from app.modules.inventory.models import Inventory

SortKey = Literal["popular", "new", "price_asc", "price_desc", "relevance"]
FacetKey = Literal["category", "size", "color", "material", "price"]

_TOKEN_RE = re.compile(r"[\w]+", re.UNICODE)


@dataclass
class CatalogFilters:
    q: str | None = None
    categories: list[str] = field(default_factory=list)
    sizes: list[str] = field(default_factory=list)
    colors: list[str] = field(default_factory=list)
    materials: list[str] = field(default_factory=list)
    collection: str | None = None
    price_min: int | None = None
    price_max: int | None = None
    in_stock: bool = False
    only_new: bool = False
    ids: list[uuid.UUID] = field(default_factory=list)
    sort: SortKey = "popular"


def search_tokens(q: str | None) -> list[str]:
    if not q:
        return []
    return [t for t in _TOKEN_RE.findall(q.lower().replace("ё", "е")) if t][:8]


def available_for_variant(variant_id_col) -> ColumnElement[int]:  # type: ignore[no-untyped-def]
    return (
        select(func.coalesce(func.sum(Inventory.on_hand - Inventory.reserved), 0))
        .where(Inventory.variant_id == variant_id_col)
        .scalar_subquery()
    )


def price_from_expr(currency: str) -> ColumnElement[int]:
    """Lowest effective price of the product's active variants in ``currency`` (NULL if none)."""
    v = aliased(ProductVariant)
    vp = aliased(VariantPrice)
    pp = aliased(ProductPrice)
    return (
        select(func.min(func.coalesce(vp.amount, pp.amount)))
        .select_from(v)
        .outerjoin(vp, and_(vp.variant_id == v.id, vp.currency == currency))
        .outerjoin(pp, and_(pp.product_id == v.product_id, pp.currency == currency))
        .where(v.product_id == Product.id, v.status == VariantStatus.active)
        .correlate(Product)
        .scalar_subquery()
    )


def search_condition(q: str) -> ColumnElement[bool] | None:
    tokens = search_tokens(q)
    if not tokens:
        return None
    prefix_query = " & ".join(f"{t}:*" for t in tokens)
    conditions = [
        Product.search_vector.op("@@")(func.to_tsquery("russian", prefix_query)),
        Product.search_vector.op("@@")(func.to_tsquery("simple", prefix_query)),
        Product.sku.ilike(f"{tokens[0]}%"),
    ]
    raw = q.strip()[:100]
    if len(raw) >= 4:
        conditions.append(func.similarity(Product.name, raw) > 0.35)  # typo tolerance (pg_trgm)
    return or_(*conditions)


def _category_ids(slugs: list[str]):  # type: ignore[no-untyped-def]
    parent = aliased(Category)
    return (
        select(Category.id)
        .outerjoin(parent, Category.parent_id == parent.id)
        .where(or_(Category.slug.in_(slugs), parent.slug.in_(slugs)))
    )


def _variant_conditions(v, f: CatalogFilters, ignore: FacetKey | None) -> list[ColumnElement[bool]]:  # type: ignore[no-untyped-def]
    sizes = [] if ignore == "size" else f.sizes
    colors = [] if ignore == "color" else f.colors
    conds: list[ColumnElement[bool]] = [v.product_id == Product.id, v.status == VariantStatus.active]
    if colors:
        conds.append(v.color_id.in_(select(Color.id).where(Color.code.in_(colors))))
    if sizes:
        conds.append(v.size_id.in_(select(Size.id).where(Size.code.in_(sizes))))
    if sizes or f.in_stock:
        conds.append(available_for_variant(v.id) > 0)
    return conds


def product_conditions(
    f: CatalogFilters, currency: str, ignore: FacetKey | None = None, *, with_variant_exists: bool = True
) -> list[ColumnElement[bool]]:
    conds: list[ColumnElement[bool]] = [Product.status == ProductStatus.published]
    if f.q and (cond := search_condition(f.q)) is not None:
        conds.append(cond)
    if f.only_new:
        conds.append(Product.is_new.is_(True))
    if f.ids:
        conds.append(Product.id.in_(f.ids))
    if f.collection:
        conds.append(
            Product.id.in_(
                select(ProductCollection.product_id)
                .join(Collection, Collection.id == ProductCollection.collection_id)
                .where(Collection.slug == f.collection, Collection.is_published.is_(True))
            )
        )
    if ignore != "category" and f.categories:
        conds.append(Product.category_id.in_(_category_ids(f.categories)))
    if ignore != "material" and f.materials:
        conds.append(Product.material_id.in_(select(Material.id).where(Material.code.in_(f.materials))))
    if ignore != "price" and (f.price_min is not None or f.price_max is not None):
        price = price_from_expr(currency)
        conds.append(price.is_not(None))
        if f.price_min is not None:
            conds.append(price >= f.price_min)
        if f.price_max is not None:
            conds.append(price <= f.price_max)
    needs_variant = f.in_stock or (ignore != "size" and f.sizes) or (ignore != "color" and f.colors)
    if with_variant_exists and needs_variant:
        v = aliased(ProductVariant)
        conds.append(exists(select(literal(1)).select_from(v).where(*_variant_conditions(v, f, ignore))))
    return conds


def listing_query(f: CatalogFilters, currency: str) -> Select:
    stmt = select(Product.id).where(*product_conditions(f, currency))
    price = price_from_expr(currency)
    if f.sort == "new":
        order = [Product.created_at.desc()]
    elif f.sort == "price_asc":
        order = [price.asc().nulls_last()]
    elif f.sort == "price_desc":
        order = [price.desc().nulls_last()]
    elif f.sort == "relevance" and f.q:
        tokens = search_tokens(f.q)
        rank = func.ts_rank(Product.search_vector, func.to_tsquery("russian", " & ".join(f"{t}:*" for t in tokens)))
        order = [rank.desc(), Product.popularity.desc()]
    else:
        order = [Product.popularity.desc(), Product.created_at.desc()]
    return stmt.order_by(*order, Product.id)


# ── Facets ───────────────────────────────────────────────────────────────────


async def compute_facets(session, f: CatalogFilters, currency: str) -> dict:  # type: ignore[no-untyped-def]
    category_rows = (
        await session.execute(
            select(Category.id, func.count(distinct(Product.id)))
            .join(Product, Product.category_id == Category.id)
            .where(*product_conditions(f, currency, "category"))
            .group_by(Category.id)
        )
    ).all()

    material_rows = (
        await session.execute(
            select(Material.code, func.count(distinct(Product.id)))
            .join(Product, Product.material_id == Material.id)
            .where(*product_conditions(f, currency, "material"))
            .group_by(Material.code)
        )
    ).all()

    v = aliased(ProductVariant)
    color_rows = (
        await session.execute(
            select(Color.code, func.count(distinct(Product.id)))
            .select_from(Product)
            .join(v, v.product_id == Product.id)
            .join(Color, Color.id == v.color_id)
            .where(
                *product_conditions(f, currency, "color", with_variant_exists=False),
                *_variant_conditions(v, f, "color"),
            )
            .group_by(Color.code)
        )
    ).all()

    v2 = aliased(ProductVariant)
    size_rows = (
        await session.execute(
            select(Size.code, func.count(distinct(Product.id)))
            .select_from(Product)
            .join(v2, v2.product_id == Product.id)
            .join(Size, Size.id == v2.size_id)
            .where(
                *product_conditions(f, currency, "size", with_variant_exists=False),
                *_variant_conditions(v2, f, "size"),
                available_for_variant(v2.id) > 0,
            )
            .group_by(Size.code)
        )
    ).all()

    price_expr = price_from_expr(currency)
    price_sub = select(price_expr.label("p")).where(*product_conditions(f, currency, "price")).subquery()
    pmin, pmax = (await session.execute(select(func.min(price_sub.c.p), func.max(price_sub.c.p)))).one()

    return {
        "categories": {row[0]: row[1] for row in category_rows},
        "materials": dict(material_rows),
        "colors": dict(color_rows),
        "sizes": dict(size_rows),
        "price": (pmin, pmax) if pmin is not None else None,
    }
