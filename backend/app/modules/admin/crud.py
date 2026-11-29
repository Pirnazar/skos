"""Generic admin CRUD router for simple entities (content blocks, dictionaries, delivery/payment settings…).

Every route checks RBAC permissions; every write is recorded in the audit log with a field-level diff.
"""

import uuid
from collections.abc import Awaitable, Callable
from typing import Any

from fastapi import APIRouter, Depends, Query, Response, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError, NotFoundError
from app.core.schemas import Page
from app.db.session import get_session
from app.db.utils import paginate
from app.modules.admin.audit import Actor, diff, record
from app.modules.auth.deps import require

Hook = Callable[[AsyncSession, Any, dict[str, Any]], Awaitable[None]]


def crud_router(
    *,
    prefix: str,
    tag: str,
    model: type,
    entity: str,
    create_schema: type[BaseModel],
    update_schema: type[BaseModel],
    out_schema: type[BaseModel],
    read_perm: str,
    write_perm: str,
    order_by: list[Any],
    validate: Hook | None = None,
    allow_delete: bool = True,
) -> APIRouter:
    router = APIRouter(prefix=prefix, tags=[tag])
    columns = [c.key for c in model.__table__.columns]  # type: ignore[attr-defined]

    def _state(obj: Any) -> dict[str, Any]:
        return {c: getattr(obj, c) for c in columns}

    async def _get(session: AsyncSession, item_id: uuid.UUID) -> Any:
        obj = await session.get(model, item_id)
        if obj is None:
            raise NotFoundError(f"{entity} не найден")
        return obj

    @router.get("", response_model=Page[out_schema], summary=f"Список: {entity}")  # type: ignore[valid-type]
    async def list_items(
        page: int = Query(1, ge=1),
        page_size: int = Query(50, ge=1, le=200),
        session: AsyncSession = Depends(get_session),
        _: Actor = Depends(require(read_perm)),
    ):
        stmt = select(model).order_by(*order_by)
        items, total = await paginate(session, stmt, page, page_size)
        return Page(items=[out_schema.model_validate(i) for i in items], page=page, page_size=page_size, total=total)

    @router.get("/{item_id}", response_model=out_schema)
    async def get_item(
        item_id: uuid.UUID, session: AsyncSession = Depends(get_session), _: Actor = Depends(require(read_perm))
    ):
        return out_schema.model_validate(await _get(session, item_id))

    @router.post("", response_model=out_schema, status_code=status.HTTP_201_CREATED)
    async def create_item(
        body: create_schema,  # type: ignore[valid-type]
        session: AsyncSession = Depends(get_session),
        actor: Actor = Depends(require(write_perm)),
    ):
        data = body.model_dump()  # type: ignore[attr-defined]
        if validate:
            await validate(session, None, data)
        obj = model(**data)
        session.add(obj)
        try:
            await session.flush()
        except IntegrityError as exc:
            raise ConflictError(f"{entity}: нарушена уникальность", code="duplicate") from exc
        await record(
            session, actor, f"{entity}.create", entity_type=entity, entity_id=obj.id, changes={"created": data}
        )
        await session.commit()
        return out_schema.model_validate(obj)

    @router.patch("/{item_id}", response_model=out_schema)
    async def update_item(
        item_id: uuid.UUID,
        body: update_schema,  # type: ignore[valid-type]
        session: AsyncSession = Depends(get_session),
        actor: Actor = Depends(require(write_perm)),
    ):
        obj = await _get(session, item_id)
        before = _state(obj)
        data = body.model_dump(exclude_unset=True)  # type: ignore[attr-defined]
        if validate:
            await validate(session, obj, data)
        for key, value in data.items():
            setattr(obj, key, value)
        try:
            await session.flush()
        except IntegrityError as exc:
            raise ConflictError(f"{entity}: нарушена уникальность", code="duplicate") from exc
        await record(
            session, actor, f"{entity}.update", entity_type=entity, entity_id=obj.id, changes=diff(before, _state(obj))
        )
        await session.commit()
        return out_schema.model_validate(obj)

    if allow_delete:

        @router.delete("/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
        async def delete_item(
            item_id: uuid.UUID,
            session: AsyncSession = Depends(get_session),
            actor: Actor = Depends(require(write_perm)),
        ):
            obj = await _get(session, item_id)
            before = _state(obj)
            await session.delete(obj)
            try:
                await session.flush()
            except IntegrityError as exc:
                raise ConflictError(f"{entity} используется и не может быть удалён", code="in_use") from exc
            await record(
                session, actor, f"{entity}.delete", entity_type=entity, entity_id=item_id, changes={"deleted": before}
            )
            await session.commit()
            return Response(status_code=status.HTTP_204_NO_CONTENT)

    return router
