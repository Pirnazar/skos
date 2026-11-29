"""Compatibility aliases for the existing Next.js storefront (API_CONTRACT.md uses ``/me/*``).

They reuse the same handlers as ``/customer/*`` and are hidden from the OpenAPI schema; new clients should use
the documented ``/customer`` paths.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_session
from app.modules.auth.deps import AuthContext, current_customer
from app.modules.orders import service as orders
from app.modules.orders.models import Order
from app.modules.orders.schemas import OrderOut, OrderSummaryOut
from app.modules.users.router import get_me, list_addresses
from app.modules.users.schemas import AddressOut, MeOut

me_router = APIRouter(prefix="/me", include_in_schema=False)
me_router.add_api_route("", get_me, methods=["GET"], response_model=MeOut)
me_router.add_api_route("/addresses", list_addresses, methods=["GET"], response_model=list[AddressOut])


@me_router.get("/orders", response_model=list[OrderSummaryOut])
async def me_orders(auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)):
    rows = await session.scalars(
        select(Order).where(Order.user_id == auth.user.id).order_by(Order.created_at.desc()).limit(200)
    )
    return [orders.summary_out(o) for o in rows.all()]


@me_router.get("/orders/{order_id}", response_model=OrderOut)
async def me_order(
    order_id: uuid.UUID, auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)
):
    return await orders.order_out(session, await orders.get_for_customer(session, order_id, auth.user.id))
