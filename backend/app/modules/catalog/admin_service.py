"""Catalog management for the admin API."""

from __future__ import annotations

import csv
import io
import uuid
from datetime import UTC, datetime

from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.errors import ConflictError, NotFoundError, ValidationFailed
from app.core.markets import CURRENCIES, enabled_markets, get_market
from app.core.text import slugify
from app.modules.admin.audit import Actor, diff, record
from app.modules.catalog.admin_schemas import (
    ImageAdminOut,
    ImportReport,
    PriceIn,
    PriceOut,
    ProductAdminOut,
    ProductCreate,
    ProductListItem,
    ProductUpdate,
    VariantAdminOut,
    VariantIn,
)
from app.modules.catalog.models import (
    Category,
    Collection,
    Color,
    Material,
    Product,
    ProductCollection,
    ProductImage,
    ProductPrice,
    ProductStatus,
    ProductType,
    ProductVariant,
    Size,
    VariantPrice,
    VariantStatus,
)
from app.modules.inventory import service as inventory
from app.modules.inventory.models import Inventory, MovementReason

AUDITED_FIELDS = [
    "name",
    "slug",
    "sku",
    "status",
    "category_id",
    "product_type_id",
    "material_id",
    "short_description",
    "description",
    "composition",
    "care",
    "fit",
    "country_of_origin",
    "is_new",
    "is_bestseller",
    "is_featured",
    "popularity",
    "requires_marking",
    "tnved_code",
    "vat_code",
    "seo_title",
    "seo_description",
    "tone",
    "size_guide_id",
    "translations",
    "attributes",
]


def _snapshot(product: Product) -> dict:
    return {
        **{f: getattr(product, f) for f in AUDITED_FIELDS},
        "prices": {p.currency: [p.amount, p.compare_at_amount] for p in product.prices},
    }


async def get_product(session: AsyncSession, product_id: uuid.UUID, *, lock: bool = False) -> Product:
    stmt = select(Product).where(Product.id == product_id).options(selectinload(Product.size_guide))
    if lock:
        stmt = stmt.with_for_update(of=Product)
    product = await session.scalar(stmt)
    if product is None:
        raise NotFoundError("Товар не найден")
    return product


async def _stock_rows(session: AsyncSession, variant_ids: list[uuid.UUID]) -> dict[uuid.UUID, tuple[int, int]]:
    if not variant_ids:
        return {}
    rows = await session.execute(
        select(Inventory.variant_id, func.sum(Inventory.on_hand), func.sum(Inventory.reserved))
        .where(Inventory.variant_id.in_(variant_ids))
        .group_by(Inventory.variant_id)
    )
    return {vid: (int(on_hand or 0), int(reserved or 0)) for vid, on_hand, reserved in rows.all()}


async def product_out(session: AsyncSession, product: Product) -> ProductAdminOut:
    await session.refresh(
        product, ["variants", "images", "prices", "collections", "category", "product_type", "material"]
    )
    stock = await _stock_rows(session, [v.id for v in product.variants])
    variants = []
    for v in product.variants:
        on_hand, reserved = stock.get(v.id, (0, 0))
        variants.append(
            VariantAdminOut(
                id=v.id,
                sku=v.sku,
                color_code=v.color.code,
                color_name=v.color.name,
                size_code=v.size.code,
                size_label=v.size.label,
                barcode=v.barcode,
                status=v.status,
                prices=[
                    PriceOut(currency=p.currency, amount=p.amount, compare_at_amount=p.compare_at_amount)
                    for p in v.prices
                ],
                on_hand=on_hand,
                reserved=reserved,
                available=on_hand - reserved,
            )
        )
    color_codes = {c.id: c.code for c in (await session.scalars(select(Color))).all()}
    return ProductAdminOut(
        id=product.id,
        slug=product.slug,
        sku=product.sku,
        name=product.name,
        short_description=product.short_description,
        description=product.description,
        translations=product.translations or {},
        status=product.status,
        category_id=product.category_id,
        category_name=product.category.name,
        product_type_code=product.product_type.code if product.product_type else None,
        material_code=product.material.code if product.material else None,
        size_guide_id=product.size_guide_id,
        composition=product.composition,
        care=product.care,
        fit=product.fit,
        country_of_origin=product.country_of_origin,
        attributes=product.attributes or {},
        tone=product.tone,
        is_new=product.is_new,
        is_bestseller=product.is_bestseller,
        is_featured=product.is_featured,
        popularity=product.popularity,
        requires_marking=product.requires_marking,
        tnved_code=product.tnved_code,
        vat_code=product.vat_code,
        seo_title=product.seo_title,
        seo_description=product.seo_description,
        is_demo=product.is_demo,
        prices=[
            PriceOut(currency=p.currency, amount=p.amount, compare_at_amount=p.compare_at_amount)
            for p in product.prices
        ],
        collection_ids=[c.id for c in product.collections],
        variants=variants,
        images=[
            ImageAdminOut(
                id=i.id,
                media_id=i.media_id,
                url=i.media.url,
                thumb_url=i.media.rendition_url("thumb"),
                width=i.media.width,
                height=i.media.height,
                alt=i.alt,
                color_code=color_codes.get(i.color_id),
                sort_order=i.sort_order,
                is_primary=i.is_primary,
                is_demo=i.media.is_demo,
            )
            for i in product.images
        ],
        total_available=sum(v.available for v in variants if v.status == VariantStatus.active),
        created_at=product.created_at,
        updated_at=product.updated_at,
        published_at=product.published_at,
    )


async def list_items(session: AsyncSession, products: list[Product]) -> list[ProductListItem]:
    stock = await _stock_rows(session, [v.id for p in products for v in p.variants])
    currency = get_market(None).currency
    out = []
    for p in products:
        price = next((x for x in p.prices if x.currency == currency), None)
        if price is None:
            price = next(iter(sorted(p.prices, key=lambda item: item.currency)), None)
        images = sorted(p.images, key=lambda i: (not i.is_primary, i.sort_order))
        out.append(
            ProductListItem(
                id=p.id,
                slug=p.slug,
                sku=p.sku,
                name=p.name,
                status=p.status,
                category_name=p.category.name,
                price=PriceOut(currency=price.currency, amount=price.amount, compare_at_amount=price.compare_at_amount)
                if price
                else None,
                variant_count=len(p.variants),
                total_available=sum(
                    stock.get(v.id, (0, 0))[0] - stock.get(v.id, (0, 0))[1]
                    for v in p.variants
                    if v.status == VariantStatus.active
                ),
                image_url=images[0].media.rendition_url("thumb") if images else None,
                is_new=p.is_new,
                is_bestseller=p.is_bestseller,
                is_featured=p.is_featured,
                updated_at=p.updated_at,
            )
        )
    return out


# ── Dictionaries ─────────────────────────────────────────────────────────────


async def _by_code(session: AsyncSession, model: type, code: str | None, field: str):  # type: ignore[no-untyped-def]
    if code is None:
        return None
    obj = await session.scalar(select(model).where(model.code == code))  # type: ignore[attr-defined]
    if obj is None:
        raise ValidationFailed(f"Неизвестный код: {code}", field_errors={field: ["not_found"]})
    return obj


async def _ensure_category(session: AsyncSession, category_id: uuid.UUID) -> Category:
    category = await session.get(Category, category_id)
    if category is None:
        raise ValidationFailed("Категория не найдена", field_errors={"categoryId": ["not_found"]})
    return category


async def refresh_search_keywords(session: AsyncSession, product: Product) -> None:
    """Search document = name/sku/description (generated column) + derived keywords below."""
    parts: list[str] = []
    category = await session.get(Category, product.category_id)
    for obj in (category, product.product_type, product.material):
        if obj is not None:
            parts.append(obj.name)
            parts.extend(t.get("name", "") for t in (obj.translations or {}).values())
    color_ids = {v.color_id for v in product.variants}
    if color_ids:
        for color in (await session.scalars(select(Color).where(Color.id.in_(color_ids)))).all():
            parts.append(color.name)
            parts.extend(t.get("name", "") for t in (color.translations or {}).values())
    manual = (product.attributes or {}).get("keywords", "")
    if manual:
        parts.append(manual)
    product.search_keywords = " ".join(p for p in parts if p)[:500]


def _set_prices(product: Product, prices: list[PriceIn]) -> None:
    currencies = [p.currency for p in prices]
    if len(set(currencies)) != len(currencies):
        raise ValidationFailed("Валюта указана дважды", field_errors={"prices": ["duplicate_currency"]})
    existing = {p.currency: p for p in product.prices}
    keep = set()
    for price in prices:
        keep.add(price.currency)
        if price.currency in existing:
            existing[price.currency].amount = price.amount
            existing[price.currency].compare_at_amount = price.compare_at_amount
        else:
            product.prices.append(
                ProductPrice(currency=price.currency, amount=price.amount, compare_at_amount=price.compare_at_amount)
            )
    for currency, row in existing.items():
        if currency not in keep:
            product.prices.remove(row)


def _set_variant_prices(variant: ProductVariant, prices: list[PriceIn]) -> None:
    variant.prices.clear()
    for price in prices:
        variant.prices.append(
            VariantPrice(currency=price.currency, amount=price.amount, compare_at_amount=price.compare_at_amount)
        )


async def _unique_slug(session: AsyncSession, base: str, exclude: uuid.UUID | None = None) -> str:
    slug, n = base, 1
    while True:
        stmt = select(Product.id).where(Product.slug == slug)
        if exclude:
            stmt = stmt.where(Product.id != exclude)
        if await session.scalar(stmt) is None:
            return slug
        n += 1
        slug = f"{base}-{n}"


async def add_variant(session: AsyncSession, product: Product, data: VariantIn, actor: Actor) -> ProductVariant:
    color = await _by_code(session, Color, data.color_code, "colorCode")
    size = await _by_code(session, Size, data.size_code, "sizeCode")
    if any(v.color_id == color.id and v.size_id == size.id for v in product.variants):
        raise ConflictError("Такой вариант (цвет × размер) уже существует", code="variant_exists")
    sku = data.sku or f"{product.sku}-{color.sku_code}-{size.code.upper()}"
    variant = ProductVariant(
        sku=sku,
        color_id=color.id,
        size_id=size.id,
        barcode=data.barcode,
        weight_grams=data.weight_grams,
        sort_order=len(product.variants),
        prices=[],
    )
    variant.color, variant.size = color, size
    product.variants.append(variant)
    _set_variant_prices(variant, data.prices)
    try:
        await session.flush()
    except IntegrityError as exc:
        raise ConflictError(f"SKU {sku} уже используется", code="sku_taken") from exc
    if data.initial_stock:
        await inventory.adjust(
            session,
            variant_id=variant.id,
            warehouse_id=None,
            delta=data.initial_stock,
            reason=MovementReason.receipt,
            comment="Начальный остаток",
            actor_user_id=actor.user_id,
        )
    return variant


async def _apply(session: AsyncSession, product: Product, data: ProductCreate | ProductUpdate) -> None:
    fields = data.model_dump(
        exclude_unset=True,
        exclude={"product_type_code", "material_code", "collection_ids", "keywords", "prices", "variants"},
    )
    if "category_id" in fields and fields["category_id"] is not None:
        await _ensure_category(session, fields["category_id"])
    for key, value in fields.items():
        if key == "category_id" and value is None:
            continue
        setattr(product, key, value)
    provided = data.model_fields_set
    if "product_type_code" in provided:
        pt = await _by_code(session, ProductType, data.product_type_code, "productTypeCode")
        product.product_type_id = pt.id if pt else None
    if "material_code" in provided:
        m = await _by_code(session, Material, data.material_code, "materialCode")
        product.material_id = m.id if m else None
    if "keywords" in provided:
        product.attributes = {**(product.attributes or {}), "keywords": data.keywords or ""}
    if "collection_ids" in provided and data.collection_ids is not None:
        found = (await session.scalars(select(Collection).where(Collection.id.in_(data.collection_ids)))).all()
        if len(found) != len(set(data.collection_ids)):
            raise ValidationFailed("Коллекция не найдена", field_errors={"collectionIds": ["not_found"]})
        product.collections = list(found)


async def create_product(session: AsyncSession, data: ProductCreate, actor: Actor) -> Product:
    await _ensure_category(session, data.category_id)
    if await session.scalar(select(Product.id).where(Product.sku == data.sku)):
        raise ConflictError("Артикул уже используется", code="sku_taken")
    product = Product(
        name=data.name,
        sku=data.sku,
        slug=await _unique_slug(session, data.slug or slugify(data.name)),
        category_id=data.category_id,
        status=ProductStatus.draft,
        prices=[],
        variants=[],
        images=[],
        collections=[],
        translations={},
        attributes={},
    )
    await _apply(session, product, data)
    if data.slug:
        product.slug = await _unique_slug(session, data.slug)
    _set_prices(product, data.prices)
    session.add(product)
    await session.flush()
    for v in data.variants:
        await add_variant(session, product, v, actor)
    await session.refresh(product, ["product_type", "material"])
    await refresh_search_keywords(session, product)
    await record(
        session,
        actor,
        "product.create",
        entity_type="product",
        entity_id=product.id,
        changes={"created": _snapshot(product)},
    )
    return product


async def update_product(session: AsyncSession, product: Product, data: ProductUpdate, actor: Actor) -> Product:
    before = _snapshot(product)
    if data.sku and data.sku != product.sku and await session.scalar(select(Product.id).where(Product.sku == data.sku)):
        raise ConflictError("Артикул уже используется", code="sku_taken")
    await _apply(session, product, data)
    if data.slug and data.slug != before["slug"]:
        product.slug = await _unique_slug(session, data.slug, exclude=product.id)
    await session.flush()
    await session.refresh(product, ["product_type", "material"])
    await refresh_search_keywords(session, product)
    await record(
        session,
        actor,
        "product.update",
        entity_type="product",
        entity_id=product.id,
        changes=diff(before, _snapshot(product)),
    )
    return product


async def set_prices(session: AsyncSession, product: Product, prices: list[PriceIn], actor: Actor) -> None:
    before = _snapshot(product)["prices"]
    _set_prices(product, prices)
    await session.flush()
    await record(
        session,
        actor,
        "product.prices",
        entity_type="product",
        entity_id=product.id,
        changes={"prices": {"from": before, "to": _snapshot(product)["prices"]}},
    )


def publish_problems(product: Product) -> list[str]:
    problems = []
    active = [v for v in product.variants if v.status == VariantStatus.active]
    if not active:
        problems.append("no_active_variants")
    # A product may be priced for some markets only (no price → "price on request" there, not sellable).
    currencies = {m.currency for m in enabled_markets()}
    priced = {p.currency for p in product.prices} | {vp.currency for v in active for vp in v.prices}
    if not priced & currencies:
        problems.append("no_price")
    if not product.name.strip():
        problems.append("no_name")
    return problems


async def set_status(session: AsyncSession, product: Product, status: ProductStatus, actor: Actor) -> None:
    if status == ProductStatus.published:
        problems = publish_problems(product)
        if problems:
            raise ConflictError("Товар не готов к публикации", code="not_publishable", details={"problems": problems})
        product.published_at = product.published_at or datetime.now(UTC)
    previous = product.status
    product.status = status
    await record(
        session,
        actor,
        f"product.{status}",
        entity_type="product",
        entity_id=product.id,
        changes={"status": {"from": previous, "to": status}},
    )


async def delete_product(session: AsyncSession, product: Product, actor: Actor) -> str:
    """Products with order history are archived (snapshots stay intact); others are deleted."""
    from app.modules.orders.models import OrderItem

    has_orders = await session.scalar(select(OrderItem.id).where(OrderItem.product_id == product.id).limit(1))
    if has_orders:
        product.status = ProductStatus.archived
        result = "archived"
    else:
        try:
            await session.delete(product)
            await session.flush()
            result = "deleted"
        except IntegrityError as exc:
            raise ConflictError("Товар используется (резервы, коды маркировки)", code="in_use") from exc
    await record(session, actor, f"product.{result}", entity_type="product", entity_id=product.id)
    return result


# ── CSV import / export ──────────────────────────────────────────────────────

CSV_COLUMNS = [
    "product_sku",
    "product_slug",
    "name",
    "category_slug",
    "status",
    "material_code",
    "product_type_code",
    "variant_sku",
    "color_code",
    "size_code",
    "variant_status",
    "price_rub",
    "compare_at_rub",
    "price_tmt",
    "compare_at_tmt",
    "on_hand",
    "barcode",
]


def _fmt_money(amount: int | None) -> str:
    if amount is None:
        return ""
    return f"{amount // 100}.{amount % 100:02d}"


def _parse_money(value: str) -> int | None:
    value = (value or "").strip().replace(" ", "").replace(",", ".")
    if not value:
        return None
    whole, _, frac = value.partition(".")
    if not whole.isdigit() or (frac and not frac.isdigit()) or len(frac) > 2:
        raise ValueError("invalid_money")
    return int(whole) * 100 + int((frac + "00")[:2])


async def export_csv(session: AsyncSession) -> str:
    products = (
        (await session.scalars(select(Product).where(Product.status != ProductStatus.archived).order_by(Product.sku)))
        .unique()
        .all()
    )
    stock = await _stock_rows(session, [v.id for p in products for v in p.variants])
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(CSV_COLUMNS)
    for p in products:
        pp = {x.currency: x for x in p.prices}
        for v in p.variants:
            vp = {x.currency: x for x in v.prices}

            def price(cur: str, field: str, vp=vp, pp=pp) -> str:  # type: ignore[no-untyped-def]
                src = vp.get(cur) or pp.get(cur)
                return _fmt_money(getattr(src, field)) if src else ""

            writer.writerow(
                [
                    p.sku,
                    p.slug,
                    p.name,
                    p.category.slug,
                    p.status,
                    p.material.code if p.material else "",
                    p.product_type.code if p.product_type else "",
                    v.sku,
                    v.color.code,
                    v.size.code,
                    v.status,
                    price("RUB", "amount"),
                    price("RUB", "compare_at_amount"),
                    price("TMT", "amount"),
                    price("TMT", "compare_at_amount"),
                    stock.get(v.id, (0, 0))[0],
                    v.barcode or "",
                ]
            )
    return buffer.getvalue()


async def import_csv(session: AsyncSession, content: str, actor: Actor, *, dry_run: bool) -> ImportReport:
    """Upserts products/variants by SKU. Stock in the file sets on_hand via an audited inventory movement.
    Runs in a savepoint: on dry_run (or any row error) nothing is persisted."""
    reader = csv.DictReader(io.StringIO(content))
    missing = [
        c
        for c in ("product_sku", "name", "category_slug", "variant_sku", "color_code", "size_code")
        if c not in (reader.fieldnames or [])
    ]
    if missing:
        raise ValidationFailed("В CSV нет обязательных колонок", details={"missing": missing})
    report = ImportReport(
        dry_run=dry_run,
        rows=0,
        products_created=0,
        products_updated=0,
        variants_created=0,
        variants_updated=0,
        errors=[],
    )
    categories = {c.slug: c for c in (await session.scalars(select(Category))).all()}
    colors = {c.code: c for c in (await session.scalars(select(Color))).all()}
    sizes = {s.code: s for s in (await session.scalars(select(Size))).all()}
    products: dict[str, Product] = {}
    nested = await session.begin_nested()
    for index, row in enumerate(reader, start=2):
        report.rows += 1
        if report.rows > 20_000:
            report.errors.append({"row": index, "error": "too_many_rows"})
            break
        try:
            sku = row["product_sku"].strip()
            category = categories.get(row["category_slug"].strip())
            if not sku or category is None:
                raise ValueError("unknown_category" if sku else "product_sku_required")
            product = products.get(sku) or await session.scalar(select(Product).where(Product.sku == sku))
            if product is None:
                product = Product(
                    sku=sku,
                    name=row["name"].strip(),
                    category_id=category.id,
                    prices=[],
                    variants=[],
                    images=[],
                    collections=[],
                    translations={},
                    attributes={},
                    status=ProductStatus.draft,
                    slug=await _unique_slug(session, (row.get("product_slug") or "").strip() or slugify(row["name"])),
                )
                session.add(product)
                await session.flush()
                report.products_created += 1
            elif sku not in products:
                product.name = row["name"].strip() or product.name
                product.category_id = category.id
                report.products_updated += 1
            products[sku] = product
            for cur in CURRENCIES:
                amount = _parse_money(row.get(f"price_{cur.lower()}", ""))
                if amount is not None:
                    compare = _parse_money(row.get(f"compare_at_{cur.lower()}", ""))
                    existing = next((x for x in product.prices if x.currency == cur), None)
                    if existing:
                        existing.amount, existing.compare_at_amount = amount, compare
                    else:
                        product.prices.append(ProductPrice(currency=cur, amount=amount, compare_at_amount=compare))
            color, size = colors.get(row["color_code"].strip()), sizes.get(row["size_code"].strip())
            if color is None or size is None:
                raise ValueError("unknown_color_or_size")
            variant_sku = row["variant_sku"].strip()
            variant = await session.scalar(select(ProductVariant).where(ProductVariant.sku == variant_sku))
            if variant is None:
                variant = ProductVariant(
                    sku=variant_sku,
                    color_id=color.id,
                    size_id=size.id,
                    prices=[],
                    barcode=(row.get("barcode") or "").strip() or None,
                )
                product.variants.append(variant)
                await session.flush()
                report.variants_created += 1
            else:
                if variant.product_id != product.id:
                    raise ValueError("variant_sku_belongs_to_other_product")
                variant.barcode = (row.get("barcode") or "").strip() or variant.barcode
                report.variants_updated += 1
            if (row.get("variant_status") or "").strip() in ("active", "disabled"):
                variant.status = row["variant_status"].strip()
            on_hand = (row.get("on_hand") or "").strip()
            if on_hand:
                if not on_hand.isdigit():
                    raise ValueError("invalid_on_hand")
                await inventory.adjust(
                    session,
                    variant_id=variant.id,
                    warehouse_id=None,
                    set_on_hand=int(on_hand),
                    reason=MovementReason.import_,
                    comment="CSV import",
                    actor_user_id=actor.user_id,
                )
        except (ValueError, ConflictError) as exc:
            report.errors.append({"row": index, "error": getattr(exc, "code", None) or str(exc)})
    if dry_run or report.errors:
        await nested.rollback()
        if report.errors and not dry_run:
            report.products_created = report.products_updated = report.variants_created = report.variants_updated = 0
    else:
        await nested.commit()
        await record(
            session,
            actor,
            "product.import",
            entity_type="product",
            changes={
                "rows": report.rows,
                "created": report.products_created,
                "variantsCreated": report.variants_created,
            },
        )
    return report


async def delete_variant(session: AsyncSession, product: Product, variant_id: uuid.UUID, actor: Actor) -> None:
    variant = next((v for v in product.variants if v.id == variant_id), None)
    if variant is None:
        raise NotFoundError("Вариант не найден")
    try:
        await session.execute(
            delete(Inventory).where(Inventory.variant_id == variant.id, Inventory.on_hand == 0, Inventory.reserved == 0)
        )
        product.variants.remove(variant)
        await session.flush()
    except IntegrityError as exc:
        raise ConflictError(
            "Вариант используется (остатки, резервы, маркировка). Отключите его вместо удаления", code="variant_in_use"
        ) from exc
    await record(
        session,
        actor,
        "variant.delete",
        entity_type="product_variant",
        entity_id=variant_id,
        changes={"sku": variant.sku},
    )


async def set_collection_products(session: AsyncSession, collection: Collection, product_ids: list[uuid.UUID]) -> None:
    await session.execute(delete(ProductCollection).where(ProductCollection.collection_id == collection.id))
    for position, pid in enumerate(dict.fromkeys(product_ids)):
        session.add(ProductCollection(collection_id=collection.id, product_id=pid, sort_order=position))


async def attach_image(
    session: AsyncSession, product: Product, media_id: uuid.UUID, *, alt: str, color_code: str | None, is_primary: bool
) -> ProductImage:
    color = await _by_code(session, Color, color_code, "colorCode") if color_code else None
    if is_primary or not product.images:
        for img in product.images:
            img.is_primary = False
        is_primary = True
    image = ProductImage(
        media_id=media_id,
        alt=alt,
        color_id=color.id if color else None,
        sort_order=len(product.images),
        is_primary=is_primary,
    )
    product.images.append(image)
    await session.flush()
    await session.refresh(image, ["media"])
    return image
