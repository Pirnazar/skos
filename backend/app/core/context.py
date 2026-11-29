"""Per-request storefront context: locale (?locale / Accept-Language) and market (?market / X-Market)."""

from __future__ import annotations

from dataclasses import dataclass

from fastapi import Header, Query

from app.core.config import get_settings
from app.core.markets import LOCALES, MarketConfig, get_market


@dataclass(frozen=True)
class StoreContext:
    locale: str
    market: MarketConfig

    @property
    def currency(self) -> str:
        return self.market.currency


def _pick_locale(query_locale: str | None, accept_language: str | None) -> str:
    if query_locale and query_locale.lower() in LOCALES:
        return query_locale.lower()
    if accept_language:
        for part in accept_language.split(","):
            tag = part.split(";")[0].strip().lower()[:2]
            if tag in LOCALES:
                return tag
    return get_settings().default_locale


async def store_context(
    locale: str | None = Query(None, description="Язык ответа: ru | tk"),
    market: str | None = Query(None, description="Рынок: RU | TM (валюта, доставка, оплата)"),
    accept_language: str | None = Header(None, include_in_schema=False),
    x_market: str | None = Header(None, include_in_schema=False),
) -> StoreContext:
    return StoreContext(locale=_pick_locale(locale, accept_language), market=get_market(market or x_market))
