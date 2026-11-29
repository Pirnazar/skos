import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ValidationFailed
from app.core.schemas import Page
from app.db.session import get_session
from app.modules.admin.audit import Actor, record
from app.modules.auth.deps import require
from app.modules.auth.permissions import P
from app.modules.orders import service as orders
from app.modules.orders.models import ActorType, Order
from app.modules.returns import service
from app.modules.returns.models import Return
from app.modules.returns.schemas import ReturnCreate, ReturnDecision, ReturnOut, ReturnReceive, ReturnRefund

router = APIRouter(prefix="/returns", tags=["admin: returns"])


@router.get("", response_model=Page[ReturnOut])
async def list_returns(
    status_: Annotated[str | None, Query(alias="status")] = None,
    order_id: uuid.UUID | None = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=200)] = 50,
    session: AsyncSession = Depends(get_session),
    _: Actor = Depends(require(P.returns_read)),
):
    stmt = select(Return, Order).join(Order, Order.id == Return.order_id)
    if status_:
        stmt = stmt.where(Return.status == status_)
    if order_id:
        stmt = stmt.where(Return.order_id == order_id)
    from sqlalchemy import func

    total = await session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = (
        await session.execute(stmt.order_by(Return.created_at.desc()).limit(page_size).offset((page - 1) * page_size))
    ).all()
    return Page(items=[service.return_out(r, o) for r, o in rows], page=page, page_size=page_size, total=total)


@router.post(
    "/orders/{order_id}",
    response_model=ReturnOut,
    status_code=status.HTTP_201_CREATED,
    summary="Оформить возврат от имени покупателя (например, по обращению в поддержку)",
)
async def create_for_order(
    order_id: uuid.UUID,
    body: ReturnCreate,
    ignore_window: bool = False,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.returns_manage)),
):
    order = await orders.lock_order(session, order_id)
    ret = await service.create_return(
        session, order, body, actor=actor, actor_type=ActorType.admin, enforce_window=not ignore_window
    )
    await record(
        session,
        actor,
        "return.create",
        entity_type="return",
        entity_id=ret.id,
        changes={"orderId": str(order_id), "ignoreWindow": ignore_window},
    )
    await session.commit()
    return service.return_out(ret, order)


@router.get("/{return_id}", response_model=ReturnOut)
async def get_return(
    return_id: uuid.UUID, session: AsyncSession = Depends(get_session), _: Actor = Depends(require(P.returns_read))
):
    ret, order = await service.lock_return(session, return_id)
    await session.rollback()
    return service.return_out(ret, order)


@router.post("/{return_id}/approve", response_model=ReturnOut)
async def approve(
    return_id: uuid.UUID,
    body: ReturnDecision,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.returns_manage)),
):
    ret, order = await service.lock_return(session, return_id)
    await service.approve(session, ret, order, actor, body.comment)
    await session.commit()
    return service.return_out(ret, order)


@router.post("/{return_id}/reject", response_model=ReturnOut)
async def reject(
    return_id: uuid.UUID,
    body: ReturnDecision,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.returns_manage)),
):
    ret, order = await service.lock_return(session, return_id)
    await service.reject(session, ret, order, actor, body.comment)
    await session.commit()
    return service.return_out(ret, order)


@router.post(
    "/{return_id}/receive", response_model=ReturnOut, summary="Товар получен: состояние позиций, возврат на склад"
)
async def receive(
    return_id: uuid.UUID,
    body: ReturnReceive,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.returns_manage, P.inventory_write)),
):
    ret, order = await service.lock_return(session, return_id)
    conditions = {i.return_item_id: i.condition for i in body.items}
    if len(conditions) != len(body.items):
        raise ValidationFailed("Позиции повторяются", field_errors={"items": ["duplicate"]})
    await service.receive(session, ret, order, actor, conditions, body.comment)
    await session.commit()
    return service.return_out(ret, order)


@router.post(
    "/{return_id}/refund",
    response_model=ReturnOut,
    summary="Вернуть деньги (только после получения товара; идемпотентно)",
)
async def refund(
    return_id: uuid.UUID,
    body: ReturnRefund,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.returns_manage, P.refunds_create)),
):
    ret, order = await service.lock_return(session, return_id)
    await service.refund(session, ret, order, actor, body.refund_shipping, body.comment)
    await session.commit()
    return service.return_out(ret, order)
