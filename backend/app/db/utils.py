from __future__ import annotations

from typing import Any, TypeVar

from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import NotFoundError

T = TypeVar("T")


async def paginate(session: AsyncSession, stmt: Select, page: int, page_size: int) -> tuple[list[Any], int]:
    total = await session.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    rows = (await session.scalars(stmt.limit(page_size).offset((page - 1) * page_size))).unique().all()
    return list(rows), int(total or 0)


async def get_or_404(session: AsyncSession, model: type[T], ident: Any, message: str | None = None) -> T:
    obj = await session.get(model, ident)
    if obj is None:
        raise NotFoundError(message or f"{model.__name__} не найден")
    return obj


def escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
