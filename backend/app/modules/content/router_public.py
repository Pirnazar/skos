from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.context import StoreContext, store_context
from app.core.errors import NotFoundError
from app.db.session import get_session
from app.modules.content import service
from app.modules.content.service import (
    BannerOut,
    FaqOut,
    HomeOut,
    LegalDocumentOut,
    MarketOut,
    PageOut,
    PublicSettingsOut,
)

router = APIRouter(tags=["public: content"])
CACHE = "public, max-age=60, stale-while-revalidate=300"


@router.get("/home", response_model=HomeOut, summary="Главная страница: бренд, hero, баннеры, блоки с товарами")
async def home(
    response: Response, ctx: StoreContext = Depends(store_context), session: AsyncSession = Depends(get_session)
):
    response.headers["Cache-Control"] = CACHE
    return await service.home(session, ctx)


@router.get("/banners", response_model=list[BannerOut])
async def banners(
    placement: str | None = None,
    ctx: StoreContext = Depends(store_context),
    session: AsyncSession = Depends(get_session),
):
    return await service.active_banners(session, ctx.locale, placement)


@router.get("/pages/{slug}", response_model=PageOut, responses={404: {"description": "Страница не найдена"}})
async def page(
    slug: str,
    response: Response,
    ctx: StoreContext = Depends(store_context),
    session: AsyncSession = Depends(get_session),
):
    out = await service.get_page(session, slug[:120], ctx.locale)
    if out is None:
        raise NotFoundError("Страница не найдена")
    response.headers["Cache-Control"] = CACHE
    return out


@router.get("/faq", response_model=list[FaqOut])
async def faq(ctx: StoreContext = Depends(store_context), session: AsyncSession = Depends(get_session)):
    return await service.faq(session, ctx.locale)


@router.get("/settings", response_model=PublicSettingsOut, summary="Бренд, контакты, соцсети, SEO, реквизиты продавца")
async def settings(
    response: Response, ctx: StoreContext = Depends(store_context), session: AsyncSession = Depends(get_session)
):
    response.headers["Cache-Control"] = CACHE
    return await service.public_settings(session, ctx.locale)


@router.get("/markets", response_model=list[MarketOut], summary="Рынки: валюта, регионы, правила checkout")
async def markets(ctx: StoreContext = Depends(store_context)):
    return service.markets(ctx.locale)


@router.get("/legal/{kind}", response_model=LegalDocumentOut)
async def legal_document(
    kind: Literal["privacy_policy", "personal_data_consent", "terms_of_sale", "marketing_consent"],
    session: AsyncSession = Depends(get_session),
):
    doc = await service.legal_document(session, kind)
    if doc is None:
        raise NotFoundError("Документ не опубликован")
    return doc
