from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.context import StoreContext
from app.core.i18n import tr
from app.core.schemas import CamelModel, Money
from app.integrations.shipping import Destination, PickupPoint, ShippingQuote, get_shipping_provider
from app.modules.shipping.models import ShippingMethod

NOT_CONNECTED_REASON = {
    "ru": "Служба доставки пока не подключена",
    "tk": "Eltip beriş gullugy entek birikdirilmedi",
}


class ShippingMethodOut(CamelModel):
    id: str
    title: str
    description: str = ""
    requires_address: bool
    requires_pickup_point: bool = False
    price: Money | None
    free_from: Money | None = None
    eta: str | None = None
    is_available: bool
    unavailable_reason: str | None = None


class PickupPointOut(CamelModel):
    id: str
    name: str
    address: str
    city: str = ""
    hours: str | None = None


def availability_of(method: ShippingMethod, locale: str) -> tuple[bool, str | None]:
    provider = get_shipping_provider(method.provider)
    if not provider.is_configured():
        return False, NOT_CONNECTED_REASON.get(locale, NOT_CONNECTED_REASON["ru"])
    if method.unavailable_reason:
        return False, tr(method, "unavailable_reason", locale)
    return True, None


async def list_methods(session: AsyncSession, ctx: StoreContext) -> list[ShippingMethodOut]:
    methods = (
        await session.scalars(
            select(ShippingMethod)
            .where(ShippingMethod.market == ctx.market.code, ShippingMethod.is_enabled.is_(True))
            .order_by(ShippingMethod.sort_order, ShippingMethod.code)
        )
    ).all()
    out = []
    for m in methods:
        available, reason = availability_of(m, ctx.locale)
        out.append(
            ShippingMethodOut(
                id=m.code,
                title=tr(m, "title", ctx.locale),
                description=tr(m, "description", ctx.locale),
                requires_address=m.requires_address,
                requires_pickup_point=m.requires_pickup_point,
                price=Money(amount=m.price_amount, currency=ctx.currency) if m.price_amount is not None else None,
                free_from=Money(amount=m.free_from_amount, currency=ctx.currency) if m.free_from_amount else None,
                eta=tr(m, "eta_text", ctx.locale) or None,
                is_available=available,
                unavailable_reason=reason,
            )
        )
    return out


async def get_method(session: AsyncSession, market: str, code: str) -> ShippingMethod | None:
    return await session.scalar(
        select(ShippingMethod).where(
            ShippingMethod.market == market, ShippingMethod.code == code, ShippingMethod.is_enabled.is_(True)
        )
    )


def quote(method: ShippingMethod, region: str | None, country: str, goods_amount: int) -> ShippingQuote:
    if method.allowed_regions and region and region not in method.allowed_regions:
        return ShippingQuote(None, False)
    provider = get_shipping_provider(method.provider)
    return provider.quote(method, Destination(country=country, region=region or ""), goods_amount)


def region_allowed(method: ShippingMethod, region: str) -> bool:
    return not method.allowed_regions or region in method.allowed_regions


def pickup_points(method: ShippingMethod, city: str | None) -> list[PickupPoint]:
    return get_shipping_provider(method.provider).pickup_points(method, city)
