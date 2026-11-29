from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.context import StoreContext
from app.core.i18n import tr
from app.integrations.payments import provider_ready
from app.modules.checkout.schemas import PaymentMethodOut
from app.modules.payments.models import PaymentMethod

NOT_CONNECTED = {"ru": "Платёжный сервис не подключён", "tk": "Töleg hyzmaty birikdirilmedi"}


def availability_of(method: PaymentMethod, locale: str) -> tuple[bool, str | None]:
    if not provider_ready(method.provider):
        return False, NOT_CONNECTED.get(locale, NOT_CONNECTED["ru"])
    if method.unavailable_reason:
        return False, tr(method, "unavailable_reason", locale)
    return True, None


async def list_methods(session: AsyncSession, ctx: StoreContext) -> list[PaymentMethodOut]:
    methods = (
        await session.scalars(
            select(PaymentMethod)
            .where(PaymentMethod.market == ctx.market.code, PaymentMethod.is_enabled.is_(True))
            .order_by(PaymentMethod.sort_order, PaymentMethod.code)
        )
    ).all()
    out = []
    for m in methods:
        available, reason = availability_of(m, ctx.locale)
        out.append(
            PaymentMethodOut(
                id=m.code,
                kind=m.kind,
                title=tr(m, "title", ctx.locale),
                description=tr(m, "description", ctx.locale),
                is_available=available,
                unavailable_reason=reason,
                shipping_method_ids=m.shipping_method_codes,
            )
        )
    return out


async def get_method(session: AsyncSession, market: str, code: str) -> PaymentMethod | None:
    return await session.scalar(
        select(PaymentMethod).where(
            PaymentMethod.market == market, PaymentMethod.code == code, PaymentMethod.is_enabled.is_(True)
        )
    )
