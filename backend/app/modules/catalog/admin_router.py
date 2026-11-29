import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, Form, Query, Response, UploadFile, status
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError, NotFoundError, ValidationFailed
from app.core.schemas import Page
from app.core.text import slugify
from app.db.session import get_session
from app.db.utils import escape_like, paginate
from app.modules.admin.audit import Actor, diff, record, snapshot
from app.modules.admin.crud import crud_router
from app.modules.auth.deps import require
from app.modules.auth.permissions import P
from app.modules.catalog import admin_service as svc
from app.modules.catalog.admin_schemas import (
    BulkAction,
    BulkResult,
    CategoryAdminOut,
    CategoryIn,
    CategoryUpdate,
    CollectionAdminOut,
    CollectionIn,
    CollectionProducts,
    CollectionUpdate,
    ColorIn,
    ColorOut,
    ColorUpdate,
    ImageAdminOut,
    ImageAttach,
    ImageReorder,
    ImageUpdate,
    ImportReport,
    NamedIn,
    NamedOut,
    NamedUpdate,
    PriceIn,
    ProductAdminOut,
    ProductCreate,
    ProductListItem,
    ProductUpdate,
    SizeGuideIn,
    SizeGuideOut,
    SizeGuideUpdate,
    SizeIn,
    SizeOut,
    SizeUpdate,
    VariantAdminOut,
    VariantGenerate,
    VariantIn,
    VariantUpdate,
)
from app.modules.catalog.models import (
    Category,
    Collection,
    Color,
    Material,
    Product,
    ProductCollection,
    ProductStatus,
    ProductType,
    Size,
    SizeGuide,
)
from app.modules.media import service as media_service
from app.modules.media.models import MediaFile

router = APIRouter(tags=["admin: catalog"])


# ── Products ─────────────────────────────────────────────────────────────────


@router.get("/products", response_model=Page[ProductListItem])
async def list_products(
    q: Annotated[str | None, Query(max_length=100)] = None,
    status_: Annotated[Literal["draft", "published", "hidden", "archived"] | None, Query(alias="status")] = None,
    category_id: uuid.UUID | None = None,
    collection_id: uuid.UUID | None = None,
    is_new: bool | None = None,
    is_featured: bool | None = None,
    is_bestseller: bool | None = None,
    sort: Literal["updated", "created", "name", "sku", "popularity"] = "updated",
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=200)] = 50,
    session: AsyncSession = Depends(get_session),
    _: Actor = Depends(require(P.catalog_read)),
):
    stmt = select(Product)
    if q:
        like = f"%{escape_like(q.strip())}%"
        stmt = stmt.where(or_(Product.name.ilike(like), Product.sku.ilike(like), Product.slug.ilike(like)))
    if status_:
        stmt = stmt.where(Product.status == status_)
    if category_id:
        stmt = stmt.where(Product.category_id == category_id)
    if collection_id:
        stmt = stmt.where(
            Product.id.in_(select(ProductCollection.product_id).where(ProductCollection.collection_id == collection_id))
        )
    for flag, value in (("is_new", is_new), ("is_featured", is_featured), ("is_bestseller", is_bestseller)):
        if value is not None:
            stmt = stmt.where(getattr(Product, flag).is_(value))
    order = {
        "updated": Product.updated_at.desc(),
        "created": Product.created_at.desc(),
        "name": Product.name.asc(),
        "sku": Product.sku.asc(),
        "popularity": Product.popularity.desc(),
    }[sort]
    items, total = await paginate(session, stmt.order_by(order, Product.id), page, page_size)
    return Page(items=await svc.list_items(session, items), page=page, page_size=page_size, total=total)


@router.post("/products", response_model=ProductAdminOut, status_code=status.HTTP_201_CREATED)
async def create_product(
    body: ProductCreate, session: AsyncSession = Depends(get_session), actor: Actor = Depends(require(P.catalog_write))
):
    product = await svc.create_product(session, body, actor)
    await session.commit()
    return await svc.product_out(session, product)


@router.get("/products/export.csv", summary="Экспорт товаров и вариантов в CSV")
async def export_products(
    session: AsyncSession = Depends(get_session), actor: Actor = Depends(require(P.catalog_read))
):
    content = await svc.export_csv(session)
    await record(session, actor, "product.export", entity_type="product", category="data_access")
    await session.commit()
    return Response(
        content="﻿" + content,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="skos-products.csv"'},
    )


@router.post("/products/import", response_model=ImportReport, summary="Импорт товаров из CSV (upsert по SKU)")
async def import_products(
    file: UploadFile = File(...),
    dry_run: bool = Form(True),
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.catalog_write, P.inventory_write)),
):
    raw = await file.read(5 * 1024 * 1024 + 1)
    if len(raw) > 5 * 1024 * 1024:
        raise ValidationFailed("CSV больше 5 МБ", code="file_too_large")
    try:
        content = raw.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise ValidationFailed("CSV должен быть в кодировке UTF-8", code="invalid_encoding") from exc
    report = await svc.import_csv(session, content, actor, dry_run=dry_run)
    await session.commit()
    return report


@router.post("/products/bulk", response_model=BulkResult, summary="Массовые операции с товарами")
async def bulk(
    body: BulkAction, session: AsyncSession = Depends(get_session), actor: Actor = Depends(require(P.catalog_write))
):
    if body.action in ("publish", "hide", "archive") and not actor.can(P.catalog_publish):
        from app.core.errors import ForbiddenError

        raise ForbiddenError("Нужно право catalog.publish", details={"missing": [P.catalog_publish]})
    products = (await session.scalars(select(Product).where(Product.id.in_(body.product_ids)))).unique().all()
    result = BulkResult(updated=0)
    for product in products:
        try:
            async with session.begin_nested():
                if body.action == "publish":
                    await svc.set_status(session, product, ProductStatus.published, actor)
                elif body.action == "hide":
                    await svc.set_status(session, product, ProductStatus.hidden, actor)
                elif body.action == "archive":
                    await svc.set_status(session, product, ProductStatus.archived, actor)
                elif body.action == "set_flags":
                    for flag in ("is_new", "is_bestseller", "is_featured"):
                        if getattr(body, flag) is not None:
                            setattr(product, flag, getattr(body, flag))
                elif body.action == "set_category":
                    if body.category_id is None or await session.get(Category, body.category_id) is None:
                        raise ValidationFailed("Категория не найдена", field_errors={"categoryId": ["not_found"]})
                    product.category_id = body.category_id
                elif body.action == "adjust_prices":
                    if body.currency is None or body.percent is None:
                        raise ValidationFailed("Укажите currency и percent", field_errors={"percent": ["required"]})
                    for price in product.prices:
                        if price.currency == body.currency:
                            price.amount = max(0, price.amount * (100 + body.percent) // 100)
                            if price.compare_at_amount is not None and price.compare_at_amount <= price.amount:
                                price.compare_at_amount = None
                await session.flush()
            result.updated += 1
        except (ConflictError, ValidationFailed) as exc:
            result.errors[str(product.id)] = exc.code
    await record(
        session,
        actor,
        f"product.bulk_{body.action}",
        entity_type="product",
        changes={"ids": [str(i) for i in body.product_ids], "updated": result.updated, "errors": result.errors},
    )
    await session.commit()
    return result


@router.get("/products/{product_id}", response_model=ProductAdminOut)
async def get_product(
    product_id: uuid.UUID, session: AsyncSession = Depends(get_session), _: Actor = Depends(require(P.catalog_read))
):
    return await svc.product_out(session, await svc.get_product(session, product_id))


@router.patch("/products/{product_id}", response_model=ProductAdminOut)
async def update_product(
    product_id: uuid.UUID,
    body: ProductUpdate,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.catalog_write)),
):
    product = await svc.update_product(session, await svc.get_product(session, product_id, lock=True), body, actor)
    await session.commit()
    return await svc.product_out(session, product)


@router.delete("/products/{product_id}", summary="Удалить товар (с историей заказов — архивируется)")
async def delete_product(
    product_id: uuid.UUID,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.catalog_write)),
) -> dict:
    result = await svc.delete_product(session, await svc.get_product(session, product_id, lock=True), actor)
    await session.commit()
    return {"result": result}


@router.put("/products/{product_id}/prices", response_model=ProductAdminOut, summary="Цены товара по валютам")
async def set_prices(
    product_id: uuid.UUID,
    body: list[PriceIn],
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.catalog_write)),
):
    product = await svc.get_product(session, product_id, lock=True)
    await svc.set_prices(session, product, body, actor)
    await session.commit()
    return await svc.product_out(session, product)


async def _status(session: AsyncSession, product_id: uuid.UUID, target: ProductStatus, actor: Actor) -> ProductAdminOut:
    product = await svc.get_product(session, product_id, lock=True)
    await svc.set_status(session, product, target, actor)
    await session.commit()
    return await svc.product_out(session, product)


@router.post("/products/{product_id}/publish", response_model=ProductAdminOut)
async def publish(
    product_id: uuid.UUID,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.catalog_publish)),
):
    return await _status(session, product_id, ProductStatus.published, actor)


@router.post("/products/{product_id}/hide", response_model=ProductAdminOut)
async def hide(
    product_id: uuid.UUID,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.catalog_publish)),
):
    return await _status(session, product_id, ProductStatus.hidden, actor)


@router.post("/products/{product_id}/archive", response_model=ProductAdminOut)
async def archive(
    product_id: uuid.UUID,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.catalog_publish)),
):
    return await _status(session, product_id, ProductStatus.archived, actor)


# ── Variants ─────────────────────────────────────────────────────────────────


@router.post("/products/{product_id}/variants", response_model=ProductAdminOut, status_code=status.HTTP_201_CREATED)
async def add_variant(
    product_id: uuid.UUID,
    body: VariantIn,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.catalog_write)),
):
    product = await svc.get_product(session, product_id, lock=True)
    variant = await svc.add_variant(session, product, body, actor)
    await svc.refresh_search_keywords(session, product)
    await record(
        session,
        actor,
        "variant.create",
        entity_type="product_variant",
        entity_id=variant.id,
        changes={"sku": variant.sku, "color": body.color_code, "size": body.size_code},
    )
    await session.commit()
    return await svc.product_out(session, product)


@router.post(
    "/products/{product_id}/variants/generate",
    response_model=ProductAdminOut,
    summary="Добавить размеры и цвета: создать все недостающие комбинации",
)
async def generate_variants(
    product_id: uuid.UUID,
    body: VariantGenerate,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.catalog_write)),
):
    product = await svc.get_product(session, product_id, lock=True)
    existing = {(v.color.code, v.size.code) for v in product.variants}
    created = []
    for color in body.color_codes:
        for size in body.size_codes:
            if (color, size) not in existing:
                v = await svc.add_variant(
                    session,
                    product,
                    VariantIn(color_code=color, size_code=size, initial_stock=body.initial_stock),
                    actor,
                )
                created.append(v.sku)
    await svc.refresh_search_keywords(session, product)
    await record(
        session, actor, "variant.generate", entity_type="product", entity_id=product.id, changes={"created": created}
    )
    await session.commit()
    return await svc.product_out(session, product)


@router.patch("/products/{product_id}/variants/{variant_id}", response_model=VariantAdminOut)
async def update_variant(
    product_id: uuid.UUID,
    variant_id: uuid.UUID,
    body: VariantUpdate,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.catalog_write)),
):
    product = await svc.get_product(session, product_id, lock=True)
    variant = next((v for v in product.variants if v.id == variant_id), None)
    if variant is None:
        raise NotFoundError("Вариант не найден")
    before = snapshot(variant, ["sku", "barcode", "status", "weight_grams", "sort_order"])
    data = body.model_dump(exclude_unset=True, exclude={"prices"})
    for key, value in data.items():
        setattr(variant, key, value)
    if body.prices is not None:
        svc._set_variant_prices(variant, body.prices)
    try:
        await session.flush()
    except IntegrityError as exc:
        raise ConflictError("SKU уже используется", code="sku_taken") from exc
    await record(
        session,
        actor,
        "variant.update",
        entity_type="product_variant",
        entity_id=variant.id,
        changes=diff(before, snapshot(variant, list(before)))
        | ({"prices": "updated"} if body.prices is not None else {}),
    )
    await session.commit()
    out = await svc.product_out(session, product)
    return next(v for v in out.variants if v.id == variant_id)


@router.delete("/products/{product_id}/variants/{variant_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_variant(
    product_id: uuid.UUID,
    variant_id: uuid.UUID,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.catalog_write)),
):
    product = await svc.get_product(session, product_id, lock=True)
    await svc.delete_variant(session, product, variant_id, actor)
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ── Images ───────────────────────────────────────────────────────────────────


@router.post(
    "/products/{product_id}/images",
    response_model=ImageAdminOut,
    status_code=status.HTTP_201_CREATED,
    summary="Загрузить фото товара (JPEG/PNG/WebP → WebP + миниатюры)",
)
async def upload_product_image(
    product_id: uuid.UUID,
    file: UploadFile = File(...),
    alt: str = Form("", max_length=250),
    color_code: str | None = Form(None),
    is_primary: bool = Form(False),
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.catalog_write, P.media_write)),
):
    product = await svc.get_product(session, product_id, lock=True)
    media = await media_service.store_image(
        session, await file.read(), file.content_type, filename=file.filename or "", alt=alt, uploaded_by=actor.user_id
    )
    image = await svc.attach_image(session, product, media.id, alt=alt, color_code=color_code, is_primary=is_primary)
    await record(
        session,
        actor,
        "product.image_add",
        entity_type="product",
        entity_id=product.id,
        changes={"mediaId": str(media.id)},
    )
    await session.commit()
    out = await svc.product_out(session, product)
    return next(i for i in out.images if i.id == image.id)


@router.post(
    "/products/{product_id}/images/attach",
    response_model=ImageAdminOut,
    status_code=status.HTTP_201_CREATED,
    summary="Привязать ранее загруженный файл",
)
async def attach_image(
    product_id: uuid.UUID,
    body: ImageAttach,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.catalog_write)),
):
    product = await svc.get_product(session, product_id, lock=True)
    if await session.get(MediaFile, body.media_id) is None:
        raise ValidationFailed("Файл не найден", field_errors={"mediaId": ["not_found"]})
    image = await svc.attach_image(
        session, product, body.media_id, alt=body.alt, color_code=body.color_code, is_primary=body.is_primary
    )
    await record(
        session,
        actor,
        "product.image_add",
        entity_type="product",
        entity_id=product.id,
        changes={"mediaId": str(body.media_id)},
    )
    await session.commit()
    out = await svc.product_out(session, product)
    return next(i for i in out.images if i.id == image.id)


@router.patch("/products/{product_id}/images/{image_id}", response_model=ImageAdminOut)
async def update_image(
    product_id: uuid.UUID,
    image_id: uuid.UUID,
    body: ImageUpdate,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.catalog_write)),
):
    product = await svc.get_product(session, product_id, lock=True)
    image = next((i for i in product.images if i.id == image_id), None)
    if image is None:
        raise NotFoundError("Изображение не найдено")
    data = body.model_dump(exclude_unset=True)
    if "color_code" in data:
        color = (
            await session.scalar(select(Color).where(Color.code == data.pop("color_code"))) if body.color_code else None
        )
        image.color_id = color.id if color else None
    if data.pop("is_primary", None):
        for img in product.images:
            img.is_primary = img.id == image.id
    for key, value in data.items():
        setattr(image, key, value)
    await record(
        session,
        actor,
        "product.image_update",
        entity_type="product",
        entity_id=product.id,
        changes={"imageId": str(image_id)},
    )
    await session.commit()
    out = await svc.product_out(session, product)
    return next(i for i in out.images if i.id == image_id)


@router.put("/products/{product_id}/images/order", response_model=list[ImageAdminOut], summary="Порядок фотографий")
async def reorder_images(
    product_id: uuid.UUID,
    body: ImageReorder,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.catalog_write)),
):
    product = await svc.get_product(session, product_id, lock=True)
    by_id = {i.id: i for i in product.images}
    if set(body.image_ids) != set(by_id):
        raise ValidationFailed("Нужно передать все изображения товара", field_errors={"imageIds": ["mismatch"]})
    for position, image_id in enumerate(body.image_ids):
        by_id[image_id].sort_order = position
    await record(session, actor, "product.image_reorder", entity_type="product", entity_id=product.id)
    await session.commit()
    return (await svc.product_out(session, product)).images


@router.put(
    "/products/{product_id}/images/{image_id}/file", response_model=ImageAdminOut, summary="Заменить файл изображения"
)
async def replace_image(
    product_id: uuid.UUID,
    image_id: uuid.UUID,
    file: UploadFile = File(...),
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.catalog_write, P.media_write)),
):
    product = await svc.get_product(session, product_id, lock=True)
    image = next((i for i in product.images if i.id == image_id), None)
    if image is None:
        raise NotFoundError("Изображение не найдено")
    media = await media_service.store_image(
        session,
        await file.read(),
        file.content_type,
        filename=file.filename or "",
        alt=image.alt,
        uploaded_by=actor.user_id,
    )
    old_media_id, image.media_id = image.media_id, media.id
    await record(
        session,
        actor,
        "product.image_replace",
        entity_type="product",
        entity_id=product.id,
        changes={"from": str(old_media_id), "to": str(media.id)},
    )
    await session.commit()
    await session.refresh(image, ["media"])
    out = await svc.product_out(session, product)
    return next(i for i in out.images if i.id == image_id)


@router.delete("/products/{product_id}/images/{image_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_image(
    product_id: uuid.UUID,
    image_id: uuid.UUID,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.catalog_write)),
):
    product = await svc.get_product(session, product_id, lock=True)
    image = next((i for i in product.images if i.id == image_id), None)
    if image is None:
        raise NotFoundError("Изображение не найдено")
    product.images.remove(image)
    if image.is_primary and product.images:
        product.images[0].is_primary = True
    await record(
        session,
        actor,
        "product.image_delete",
        entity_type="product",
        entity_id=product.id,
        changes={"imageId": str(image_id)},
    )
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ── Categories & collections ─────────────────────────────────────────────────


def _taxonomy_routes(model: type, entity: str, in_schema, update_schema, out_schema, path: str) -> None:  # type: ignore[no-untyped-def]
    @router.get(f"/{path}", response_model=list[out_schema], name=f"list_{entity}")
    async def list_all(session: AsyncSession = Depends(get_session), _: Actor = Depends(require(P.catalog_read))):
        return [
            out_schema.model_validate(x)
            for x in (await session.scalars(select(model).order_by(model.sort_order, model.name))).all()
        ]

    @router.post(f"/{path}", response_model=out_schema, status_code=status.HTTP_201_CREATED, name=f"create_{entity}")
    async def create(
        body: in_schema, session: AsyncSession = Depends(get_session), actor: Actor = Depends(require(P.catalog_write))
    ):
        data = body.model_dump()
        data["slug"] = data.get("slug") or slugify(data["name"])
        obj = model(**data)
        session.add(obj)
        try:
            await session.flush()
        except IntegrityError as exc:
            raise ConflictError("Slug уже используется", code="slug_taken") from exc
        await record(
            session, actor, f"{entity}.create", entity_type=entity, entity_id=obj.id, changes={"created": data}
        )
        await session.commit()
        return out_schema.model_validate(obj)

    @router.patch(f"/{path}/{{item_id}}", response_model=out_schema, name=f"update_{entity}")
    async def update(
        item_id: uuid.UUID,
        body: update_schema,
        session: AsyncSession = Depends(get_session),
        actor: Actor = Depends(require(P.catalog_write)),
    ):
        obj = await session.get(model, item_id)
        if obj is None:
            raise NotFoundError("Не найдено")
        fields = [c.key for c in model.__table__.columns]
        before = snapshot(obj, fields)
        data = body.model_dump(exclude_unset=True)
        if data.get("parent_id") == item_id:
            raise ValidationFailed("Категория не может быть родителем самой себя", field_errors={"parentId": ["self"]})
        for key, value in data.items():
            setattr(obj, key, value)
        try:
            await session.flush()
        except IntegrityError as exc:
            raise ConflictError("Slug уже используется", code="slug_taken") from exc
        await record(
            session,
            actor,
            f"{entity}.update",
            entity_type=entity,
            entity_id=obj.id,
            changes=diff(before, snapshot(obj, fields)),
        )
        await session.commit()
        return out_schema.model_validate(obj)

    @router.delete(f"/{path}/{{item_id}}", status_code=status.HTTP_204_NO_CONTENT, name=f"delete_{entity}")
    async def remove(
        item_id: uuid.UUID,
        session: AsyncSession = Depends(get_session),
        actor: Actor = Depends(require(P.catalog_write)),
    ):
        obj = await session.get(model, item_id)
        if obj is None:
            raise NotFoundError("Не найдено")
        await session.delete(obj)
        try:
            await session.flush()
        except IntegrityError as exc:
            raise ConflictError("Есть связанные товары — сначала перенесите их", code="in_use") from exc
        await record(session, actor, f"{entity}.delete", entity_type=entity, entity_id=item_id)
        await session.commit()
        return Response(status_code=status.HTTP_204_NO_CONTENT)


_taxonomy_routes(Category, "category", CategoryIn, CategoryUpdate, CategoryAdminOut, "categories")
_taxonomy_routes(Collection, "collection", CollectionIn, CollectionUpdate, CollectionAdminOut, "collections")


@router.put(
    "/collections/{collection_id}/products",
    response_model=CollectionAdminOut,
    summary="Состав коллекции (порядок сохраняется)",
)
async def set_collection_products(
    collection_id: uuid.UUID,
    body: CollectionProducts,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.catalog_write)),
):
    collection = await session.get(Collection, collection_id)
    if collection is None:
        raise NotFoundError("Коллекция не найдена")
    found = set((await session.scalars(select(Product.id).where(Product.id.in_(body.product_ids)))).all())
    if found != set(body.product_ids):
        raise ValidationFailed("Товар не найден", field_errors={"productIds": ["not_found"]})
    await svc.set_collection_products(session, collection, body.product_ids)
    await record(
        session,
        actor,
        "collection.products",
        entity_type="collection",
        entity_id=collection.id,
        changes={"productIds": [str(p) for p in body.product_ids]},
    )
    await session.commit()
    return CollectionAdminOut.model_validate(collection)


# ── Dictionaries (CRUD factory) ──────────────────────────────────────────────

for path, model, entity, create_s, update_s, out_s, order in (
    ("/colors", Color, "color", ColorIn, ColorUpdate, ColorOut, [Color.sort_order, Color.code]),
    ("/sizes", Size, "size", SizeIn, SizeUpdate, SizeOut, [Size.sort_order, Size.code]),
    ("/materials", Material, "material", NamedIn, NamedUpdate, NamedOut, [Material.code]),
    ("/product-types", ProductType, "product_type", NamedIn, NamedUpdate, NamedOut, [ProductType.code]),
    ("/size-guides", SizeGuide, "size_guide", SizeGuideIn, SizeGuideUpdate, SizeGuideOut, [SizeGuide.name]),
):
    router.include_router(
        crud_router(
            prefix=path,
            tag="admin: catalog",
            model=model,
            entity=entity,
            create_schema=create_s,
            update_schema=update_s,
            out_schema=out_s,
            read_perm=P.catalog_read,
            write_perm=P.catalog_write,
            order_by=order,
        )
    )
