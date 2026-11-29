from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import NotFoundError
from app.core.rate_limit import RateLimit
from app.db.session import get_session
from app.modules.admin.audit import Actor
from app.modules.auth.deps import AuthContext, current_customer
from app.modules.orders import service as orders
from app.modules.orders.models import ActorType, Order
from app.modules.returns import service
from app.modules.returns.models import Return
from app.modules.returns.schemas import ReturnCreate, ReturnOut

customer_router = APIRouter(tags=["customer: returns"])


@customer_router.post(
    "/orders/{order_id}/returns",
    response_model=ReturnOut,
    status_code=status.HTTP_201_CREATED,
    summary="Заявка на возврат (полный или частичный)",
)
async def request_return(
    order_id: uuid.UUID,
    body: ReturnCreate,
    auth: AuthContext = Depends(current_customer),
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("return_request", 10, 3600)),
):
    order = await orders.get_for_customer(session, order_id, auth.user.id, lock=True)
    ret = await service.create_return(
        session, order, body, actor=Actor(user_id=auth.user.id, email=None), actor_type=ActorType.customer
    )
    await session.commit()
    return service.return_out(ret, order)


@customer_router.get("/returns", response_model=list[ReturnOut])
async def my_returns(auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)):
    rows = (
        await session.execute(
            select(Return, Order)
            .join(Order, Order.id == Return.order_id)
            .where(Order.user_id == auth.user.id)
            .order_by(Return.created_at.desc())
        )
    ).all()
    return [service.return_out(r, o) for r, o in rows]


@customer_router.post("/returns/{return_id}/cancel", response_model=ReturnOut)
async def cancel_my_return(
    return_id: uuid.UUID, auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)
):
    ret, order = await service.lock_return(session, return_id)
    if order.user_id != auth.user.id:
        raise NotFoundError("Возврат не найден")
    await service.cancel_by_customer(session, ret, order, Actor(user_id=auth.user.id, email=None))
    await session.commit()
    return service.return_out(ret, order)
