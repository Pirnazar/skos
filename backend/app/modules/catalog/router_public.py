from __future__ import annotations

import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.context import StoreContext, store_context
from app.core.errors import NotFoundError
from app.core.rate_limit import RateLimit
from app.db.session import get_session
from app.modules.catalog import service
from app.modules.catalog.queries import CatalogFilters
from app.modules.catalog.schemas import (
    CategoryOut,
    CollectionOut,
    ProductListOut,
    ProductOut,
    ProductSummaryOut,
    SearchSuggestionsOut,
)

router = APIRouter(tags=["public: catalog"])

CACHE_HEADER = "public, max-age=60, stale-while-revalidate=120"


def _csv(value: str | None, limit: int = 50) -> list[str]:
    if not value:
        return []
    return [item.strip() for item in value.split(",") if item.strip()][:limit]


def _uuids(value: str | None) -> list[uuid.UUID]:
    out = []
    for item in _csv(value, 96):
        try:
            out.append(uuid.UUID(item))
        except ValueError:
            continue
    return out


@router.get("/categories", response_model=list[CategoryOut], response_model_by_alias=True)
async def categories(
    response: Response, ctx: StoreContext = Depends(store_context), session: AsyncSession = Depends(get_session)
):
    response.headers["Cache-Control"] = CACHE_HEADER
    return await service.list_categories(session, ctx)


@router.get("/collections", response_model=list[CollectionOut])
async def collections(
    response: Response, ctx: StoreContext = Depends(store_context), session: AsyncSession = Depends(get_session)
):
    response.headers["Cache-Control"] = CACHE_HEADER
    return await service.list_collections(session, ctx)


@router.get(
    "/products",
    response_model=ProductListOut,
    summary="Каталог: поиск, фильтры, сортировка, фасеты, пагинация",
)
async def products(
    response: Response,
    q: Annotated[str | None, Query(max_length=100, description="Поиск по названию, артикулу, описанию")] = None,
    category: Annotated[str | None, Query(description="Слаги категорий через запятую (OR)")] = None,
    size: Annotated[
        str | None, Query(description="Коды размеров через запятую; учитываются варианты в наличии")
    ] = None,
    color: Annotated[str | None, Query(description="Коды цветов через запятую; проверяются на одном варианте")] = None,
    material: Annotated[str | None, Query()] = None,
    collection: Annotated[str | None, Query(max_length=120)] = None,
    price_min: Annotated[int | None, Query(ge=0, description="Минорные единицы валюты рынка")] = None,
    price_max: Annotated[int | None, Query(ge=0)] = None,
    in_stock: bool = False,
    new: bool = False,
    ids: Annotated[str | None, Query(description="ID товаров через запятую (избранное)")] = None,
    sort: Literal["popular", "new", "price_asc", "price_desc", "relevance"] = "popular",
    page: Annotated[int, Query(ge=1, le=10_000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=96)] = 24,
    ctx: StoreContext = Depends(store_context),
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("catalog", 300, 60)),
):
    filters = CatalogFilters(
        q=q,
        categories=_csv(category),
        sizes=_csv(size),
        colors=_csv(color),
        materials=_csv(material),
        collection=collection,
        price_min=price_min,
        price_max=price_max,
        in_stock=in_stock,
        only_new=new,
        ids=_uuids(ids),
        sort=sort,
    )
    if ids is not None and not filters.ids:
        return ProductListOut(
            items=[],
            page=page,
            page_size=page_size,
            total=0,
            facets={"categories": [], "sizes": [], "colors": [], "materials": [], "price": None},
        )
    response.headers["Cache-Control"] = CACHE_HEADER
    return await service.list_products(session, filters, ctx, page, page_size)


@router.get("/products/{slug}", response_model=ProductOut, responses={404: {"description": "Товар не найден"}})
async def product_detail(
    slug: str,
    response: Response,
    ctx: StoreContext = Depends(store_context),
    session: AsyncSession = Depends(get_session),
):
    product = await service.get_product(session, slug[:160], ctx)
    if product is None:
        raise NotFoundError("Товар не найден")
    response.headers["Cache-Control"] = CACHE_HEADER
    return product


@router.get("/products/{product_id}/related", response_model=list[ProductSummaryOut])
async def related(
    product_id: uuid.UUID,
    limit: Annotated[int, Query(ge=1, le=24)] = 4,
    ctx: StoreContext = Depends(store_context),
    session: AsyncSession = Depends(get_session),
):
    return await service.related_products(session, product_id, ctx, limit)


@router.get("/search", response_model=SearchSuggestionsOut, summary="Быстрый поиск (подсказки)")
@router.get("/search/suggestions", response_model=SearchSuggestionsOut, include_in_schema=False)
async def search(
    q: Annotated[str, Query(max_length=100)] = "",
    ctx: StoreContext = Depends(store_context),
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("search", 120, 60)),
):
    return await service.search_suggestions(session, q, ctx)
