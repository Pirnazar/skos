"""Public catalog service: loads published products and turns them into storefront DTOs."""

from __future__ import annotations

import uuid
from collections.abc import Iterable

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.context import StoreContext
from app.core.i18n import label, tr
from app.core.schemas import Money
from app.modules.catalog.models import (
    Category,
    Collection,
    Color,
    Material,
    Product,
    ProductCollection,
    ProductImage,
    ProductStatus,
    ProductVariant,
    Size,
    VariantStatus,
)
from app.modules.catalog.prices import resolve_price
from app.modules.catalog.queries import CatalogFilters, compute_facets, listing_query, search_condition
from app.modules.catalog.schemas import (
    CategoryImage,
    CategoryOut,
    CategoryRef,
    CategorySuggestion,
    CollectionOut,
    CollectionRef,
    ColorOut,
    FacetOption,
    Facets,
    ImageOut,
    NamedRef,
    PriceRange,
    ProductListOut,
    ProductOut,
    ProductSummaryOut,
    SearchSuggestionsOut,
    SeoOut,
    SizeChartOut,
    SizeChartRow,
    SizeOut,
    SpecOut,
    VariantOut,
)
from app.modules.inventory.models import Inventory


async def availability(session: AsyncSession, variant_ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, int]:
    ids = list(variant_ids)
    if not ids:
        return {}
    rows = await session.execute(
        select(Inventory.variant_id, func.sum(Inventory.on_hand - Inventory.reserved))
        .where(Inventory.variant_id.in_(ids))
        .group_by(Inventory.variant_id)
    )
    return {vid: max(0, int(total or 0)) for vid, total in rows.all()}


async def load_products(session: AsyncSession, ids: list[uuid.UUID], *, detail: bool = False) -> list[Product]:
    """Loads products keeping the order of ``ids``."""
    if not ids:
        return []
    stmt = select(Product).where(Product.id.in_(ids))
    if detail:
        stmt = stmt.options(selectinload(Product.size_guide))
    products = {p.id: p for p in (await session.scalars(stmt)).unique().all()}
    return [products[i] for i in ids if i in products]


def size_label(size: Size, locale: str) -> str:
    if size.code == "one":
        return tr(size, "label", locale) or label("one_size", locale)
    return tr(size, "label", locale) or size.code


def _image_out(image: ProductImage, product_name: str, index: int, locale: str) -> ImageOut:
    media = image.media
    alt = tr(image, "alt", locale) or f"{product_name} — {index + 1}"
    if media.is_demo and locale:
        alt = f"{product_name} — {label('demo_photo', locale)} {index + 1}"
    return ImageOut(
        url=media.url,
        alt=alt,
        width=media.width,
        height=media.height,
        is_demo=media.is_demo,
        thumb_url=media.rendition_url("thumb"),
        color_id=None,
    )


def _ordered_images(product: Product) -> list[ProductImage]:
    return sorted(product.images, key=lambda i: (not i.is_primary, i.sort_order))


def active_variants(product: Product) -> list[ProductVariant]:
    return [v for v in product.variants if v.status == VariantStatus.active]


def summary_out(
    product: Product, ctx: StoreContext, stock: dict[uuid.UUID, int], *, image_limit: int | None = 2
) -> ProductSummaryOut:
    locale, currency = ctx.locale, ctx.currency
    name = tr(product, "name", locale)
    variants = active_variants(product)
    colors: dict[str, Color] = {}
    sizes: dict[str, Size] = {}
    for v in sorted(variants, key=lambda x: (x.color.sort_order, x.size.sort_order)):
        colors.setdefault(v.color.code, v.color)
        sizes.setdefault(v.size.code, v.size)
    images = _ordered_images(product)
    if image_limit is not None:
        images = images[:image_limit]
    color_by_id = {v.color_id: v.color.code for v in variants}

    variant_dtos = []
    for v in variants:
        price = resolve_price(product, v, currency)
        variant_dtos.append(
            VariantOut(
                id=str(v.id),
                sku=v.sku,
                color_id=v.color.code,
                size_id=v.size.code,
                price=Money(amount=price.amount, currency=currency) if price else None,
                compare_at_price=Money(amount=price.compare_at, currency=currency)
                if price and price.compare_at
                else None,
                available=stock.get(v.id, 0),
            )
        )
    image_dtos = []
    for i, img in enumerate(images):
        dto = _image_out(img, name, i, locale)
        dto.color_id = color_by_id.get(img.color_id) if img.color_id else None
        image_dtos.append(dto)

    return ProductSummaryOut(
        id=str(product.id),
        slug=product.slug,
        name=name,
        category=CategoryRef(
            id=str(product.category.id), slug=product.category.slug, name=tr(product.category, "name", locale)
        ),
        images=image_dtos,
        colors=[ColorOut(id=c.code, name=tr(c, "name", locale), hex=c.hex) for c in colors.values()],
        sizes=[SizeOut(id=s.code, label=size_label(s, locale), group=s.group) for s in sizes.values()],
        variants=variant_dtos,
        is_new=product.is_new,
        is_bestseller=product.is_bestseller,
        is_featured=product.is_featured,
        tone=product.tone,
    )


def _size_chart(product: Product, locale: str, size_codes: list[str]) -> SizeChartOut | None:
    guide = product.size_guide
    if guide is None:
        return None
    columns = (guide.columns or {}).get(locale) or (guide.columns or {}).get("ru") or []
    rows = [
        SizeChartRow(size_id=row["sizeCode"], values=[str(v) for v in row.get("values", [])])
        for row in guide.rows or []
        if not size_codes or row.get("sizeCode") in size_codes
    ]
    return SizeChartOut(columns=columns, rows=rows, note=tr(guide, "note", locale) or None)


def detail_out(product: Product, ctx: StoreContext, stock: dict[uuid.UUID, int]) -> ProductOut:
    locale = ctx.locale
    summary = summary_out(product, ctx, stock, image_limit=None)
    type_ref = (
        NamedRef(id=product.product_type.code, name=tr(product.product_type, "name", locale))
        if product.product_type
        else NamedRef(id="", name="")
    )
    material_ref = (
        NamedRef(id=product.material.code, name=tr(product.material, "name", locale))
        if product.material
        else NamedRef(id="", name="")
    )
    specs = [
        SpecOut(label=label("sku", locale), value=product.sku),
        SpecOut(label=label("category", locale), value=summary.category.name),
    ]
    if type_ref.name:
        specs.append(SpecOut(label=label("type", locale), value=type_ref.name))
    if material_ref.name:
        specs.append(SpecOut(label=label("material", locale), value=material_ref.name))
    if fit := tr(product, "fit", locale):
        specs.append(SpecOut(label=label("fit", locale), value=fit))
    specs.append(
        SpecOut(
            label=label("country", locale),
            value=tr(product, "country_of_origin", locale) or label("country_unknown", locale),
        )
    )
    return ProductOut(
        **summary.model_dump(),
        sku=product.sku,
        short_description=tr(product, "short_description", locale),
        description=tr(product, "description", locale),
        type=type_ref,
        material=material_ref,
        composition=tr(product, "composition", locale) or None,
        care=tr(product, "care", locale) or None,
        specs=specs,
        size_chart=_size_chart(product, locale, [s.id for s in summary.sizes]),
        collections=[
            CollectionRef(slug=c.slug, name=tr(c, "name", locale)) for c in product.collections if c.is_published
        ],
        seo=SeoOut(
            title=tr(product, "seo_title", locale) or None,
            description=tr(product, "seo_description", locale) or None,
        ),
        created_at=product.created_at,
    )


async def summaries(session: AsyncSession, ids: list[uuid.UUID], ctx: StoreContext) -> list[ProductSummaryOut]:
    products = await load_products(session, ids)
    stock = await availability(session, [v.id for p in products for v in p.variants])
    return [summary_out(p, ctx, stock) for p in products]


async def list_products(
    session: AsyncSession, f: CatalogFilters, ctx: StoreContext, page: int, page_size: int
) -> ProductListOut:
    stmt = listing_query(f, ctx.currency)
    total = await session.scalar(select(func.count()).select_from(stmt.order_by(None).subquery())) or 0
    ids = list((await session.scalars(stmt.limit(page_size).offset((page - 1) * page_size))).all())
    items = await summaries(session, ids, ctx)
    raw = await compute_facets(session, f, ctx.currency)
    return ProductListOut(
        items=items, page=page, page_size=page_size, total=total, facets=await _facets_out(session, raw, f, ctx)
    )


async def _facets_out(session: AsyncSession, raw: dict, f: CatalogFilters, ctx: StoreContext) -> Facets:
    locale = ctx.locale

    def keep(selected: list[str], value: str, count: int) -> bool:
        return count > 0 or value in selected

    categories = (
        await session.scalars(
            select(Category).where(Category.is_published.is_(True)).order_by(Category.sort_order, Category.name)
        )
    ).all()
    sizes = (await session.scalars(select(Size).order_by(Size.sort_order))).all()
    colors = (await session.scalars(select(Color).order_by(Color.sort_order))).all()
    materials = (await session.scalars(select(Material).order_by(Material.name))).all()
    return Facets(
        categories=[
            FacetOption(value=c.slug, label=tr(c, "name", locale), count=raw["categories"].get(c.id, 0))
            for c in categories
        ],
        sizes=[
            FacetOption(value=s.code, label=size_label(s, locale), count=raw["sizes"].get(s.code, 0), group=s.group)
            for s in sizes
            if keep(f.sizes, s.code, raw["sizes"].get(s.code, 0))
        ],
        colors=[
            FacetOption(value=c.code, label=tr(c, "name", locale), count=raw["colors"].get(c.code, 0), hex=c.hex)
            for c in colors
            if keep(f.colors, c.code, raw["colors"].get(c.code, 0))
        ],
        materials=[
            FacetOption(value=m.code, label=tr(m, "name", locale), count=raw["materials"].get(m.code, 0))
            for m in materials
            if keep(f.materials, m.code, raw["materials"].get(m.code, 0))
        ],
        price=(
            PriceRange(
                min=Money(amount=raw["price"][0], currency=ctx.currency),
                max=Money(amount=raw["price"][1], currency=ctx.currency),
            )
            if raw["price"]
            else None
        ),
    )


async def get_product(session: AsyncSession, slug: str, ctx: StoreContext) -> ProductOut | None:
    product_id = await session.scalar(
        select(Product.id).where(Product.slug == slug, Product.status == ProductStatus.published)
    )
    if product_id is None:
        return None
    [product] = await load_products(session, [product_id], detail=True)
    stock = await availability(session, [v.id for v in product.variants])
    return detail_out(product, ctx, stock)


async def related_products(
    session: AsyncSession, product_id: uuid.UUID, ctx: StoreContext, limit: int
) -> list[ProductSummaryOut]:
    product = await session.get(Product, product_id)
    if product is None:
        return []
    base = select(Product.id).where(Product.status == ProductStatus.published, Product.id != product_id)
    same = list(
        (
            await session.scalars(
                base.where(Product.category_id == product.category_id)
                .order_by(Product.popularity.desc(), Product.created_at.desc())
                .limit(limit)
            )
        ).all()
    )
    if len(same) < limit:
        same += list(
            (
                await session.scalars(
                    base.where(Product.category_id != product.category_id)
                    .order_by(Product.popularity.desc(), Product.created_at.desc())
                    .limit(limit - len(same))
                )
            ).all()
        )
    return await summaries(session, same, ctx)


async def search_suggestions(session: AsyncSession, q: str, ctx: StoreContext) -> SearchSuggestionsOut:
    query = q.strip()[:100]
    cond = search_condition(query)
    if cond is None:
        return SearchSuggestionsOut(query=query, products=[], categories=[], total=0)
    base = select(Product.id, Product.category_id).where(Product.status == ProductStatus.published, cond)
    rows = (await session.execute(base.order_by(Product.popularity.desc(), Product.id))).all()
    counts: dict[uuid.UUID, int] = {}
    for _, category_id in rows:
        counts[category_id] = counts.get(category_id, 0) + 1
    categories = (await session.scalars(select(Category).where(Category.id.in_(counts)))).all() if counts else []
    return SearchSuggestionsOut(
        query=query,
        products=await summaries(session, [r[0] for r in rows[:5]], ctx),
        categories=[
            CategorySuggestion(slug=c.slug, name=tr(c, "name", ctx.locale), count=counts[c.id]) for c in categories
        ],
        total=len(rows),
    )


def _media_image(media, alt: str) -> CategoryImage | None:  # type: ignore[no-untyped-def]
    return CategoryImage(url=media.url, alt=alt, is_demo=media.is_demo) if media else None


async def list_categories(session: AsyncSession, ctx: StoreContext) -> list[CategoryOut]:
    counts = dict(
        (
            await session.execute(
                select(Product.category_id, func.count())
                .where(Product.status == ProductStatus.published)
                .group_by(Product.category_id)
            )
        ).all()
    )
    categories = (
        await session.scalars(
            select(Category).where(Category.is_published.is_(True)).order_by(Category.sort_order, Category.name)
        )
    ).all()
    out = []
    for c in categories:
        name = tr(c, "name", ctx.locale)
        out.append(
            CategoryOut(
                id=str(c.id),
                slug=c.slug,
                name=name,
                description=tr(c, "description", ctx.locale),
                parent_id=str(c.parent_id) if c.parent_id else None,
                product_count=counts.get(c.id, 0),
                image=_media_image(c.image, name),
                tone=c.tone,
                seo=SeoOut(title=c.seo_title, description=c.seo_description),
            )
        )
    return out


async def list_collections(session: AsyncSession, ctx: StoreContext) -> list[CollectionOut]:
    counts = dict(
        (
            await session.execute(
                select(ProductCollection.collection_id, func.count())
                .join(Product, Product.id == ProductCollection.product_id)
                .where(Product.status == ProductStatus.published)
                .group_by(ProductCollection.collection_id)
            )
        ).all()
    )
    collections = (
        await session.scalars(
            select(Collection).where(Collection.is_published.is_(True)).order_by(Collection.sort_order)
        )
    ).all()
    return [
        CollectionOut(
            id=str(c.id),
            slug=c.slug,
            name=tr(c, "name", ctx.locale),
            description=tr(c, "description", ctx.locale),
            image=_media_image(c.image, tr(c, "name", ctx.locale)),
            is_featured=c.is_featured,
            product_count=counts.get(c.id, 0),
            seo=SeoOut(title=c.seo_title, description=c.seo_description),
        )
        for c in collections
    ]
