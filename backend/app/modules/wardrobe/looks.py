"""Saved looks: a name plus one catalog variant per role. Prices and stock are never stored here."""

from __future__ import annotations

import uuid

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError, NotFoundError, ValidationFailed
from app.modules.catalog.models import ProductVariant
from app.modules.wardrobe.models import TryOnJob, TryOnStatus, WardrobeLook, WardrobeLookItem
from app.modules.wardrobe.schemas import LookCreate, LookItemIn, LookItemOut, LookOut, LookUpdate
from app.modules.wardrobe.service import signed_path

MAX_LOOKS_PER_USER = 50
ROLE_ORDER = {"outerwear": 0, "tops": 1, "sets": 1, "bottoms": 2}


async def _variant_products(session: AsyncSession, ids: list[uuid.UUID]) -> dict[uuid.UUID, uuid.UUID]:
    if not ids:
        return {}
    rows = await session.execute(select(ProductVariant.id, ProductVariant.product_id).where(ProductVariant.id.in_(ids)))
    return dict(rows.all())


async def _items(session: AsyncSession, items: list[LookItemIn], *, drop_missing: bool) -> list[WardrobeLookItem]:
    known = await _variant_products(session, [i.product_variant_id for i in items])
    missing = [str(i.product_variant_id) for i in items if i.product_variant_id not in known]
    if missing and not drop_missing:
        raise ValidationFailed("Товар больше не продаётся", code="variant_not_found", details={"variantIds": missing})
    return [
        WardrobeLookItem(role=i.role, variant_id=i.product_variant_id, sort_order=ROLE_ORDER[i.role])
        for i in items
        if i.product_variant_id in known
    ]


async def _preview_asset(session: AsyncSession, user_id: uuid.UUID, try_on_id: uuid.UUID | None) -> uuid.UUID | None:
    if try_on_id is None:
        return None
    job = await session.get(TryOnJob, try_on_id)
    if job is None or job.user_id != user_id or job.status != TryOnStatus.completed or not job.result_asset_id:
        raise ValidationFailed("Результат примерки недоступен", code="preview_unavailable")
    return job.result_asset_id


async def look_out(session: AsyncSession, look: WardrobeLook) -> LookOut:
    products = await _variant_products(session, [i.variant_id for i in look.items])
    return LookOut(
        id=look.id,
        name=look.name,
        items=[
            LookItemOut(product_variant_id=i.variant_id, product_id=products[i.variant_id], role=i.role)  # type: ignore[arg-type]
            for i in look.items
            if i.variant_id in products
        ],
        preview_url=signed_path(look.preview_asset_id) if look.preview_asset_id else None,
        client_ref=look.client_ref,
        created_at=look.created_at,
        updated_at=look.updated_at,
    )


async def list_looks(session: AsyncSession, user_id: uuid.UUID) -> list[LookOut]:
    looks = (
        await session.scalars(
            select(WardrobeLook).where(WardrobeLook.user_id == user_id).order_by(WardrobeLook.created_at.desc())
        )
    ).all()
    return [await look_out(session, look) for look in looks]


async def _owned(session: AsyncSession, user_id: uuid.UUID, look_id: uuid.UUID) -> WardrobeLook:
    look = await session.get(WardrobeLook, look_id)
    if look is None or look.user_id != user_id:
        raise NotFoundError("Образ не найден", code="look_not_found")
    return look


async def create_look(
    session: AsyncSession, user_id: uuid.UUID, body: LookCreate, *, drop_missing: bool = False
) -> tuple[WardrobeLook, bool]:
    """Returns (look, created). A repeated ``clientRef`` (guest sync) returns the existing look."""
    if body.client_ref:
        existing = await session.scalar(
            select(WardrobeLook).where(WardrobeLook.user_id == user_id, WardrobeLook.client_ref == body.client_ref)
        )
        if existing is not None:
            return existing, False
    count = await session.scalar(select(func.count()).select_from(WardrobeLook).where(WardrobeLook.user_id == user_id))
    if (count or 0) >= MAX_LOOKS_PER_USER:
        raise ConflictError("Сохранено максимальное число образов", code="looks_limit_reached")
    items = await _items(session, body.items, drop_missing=drop_missing)
    if not items:
        raise ValidationFailed("Образ пуст", code="look_empty")
    look = WardrobeLook(
        user_id=user_id,
        name=body.name,
        client_ref=body.client_ref,
        preview_asset_id=await _preview_asset(session, user_id, body.preview_try_on_id),
        items=items,
    )
    session.add(look)
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        existing = await session.scalar(
            select(WardrobeLook).where(WardrobeLook.user_id == user_id, WardrobeLook.client_ref == body.client_ref)
        )
        if existing is None:
            raise
        return existing, False
    await session.refresh(look)
    return look, True


async def update_look(session: AsyncSession, user_id: uuid.UUID, look_id: uuid.UUID, body: LookUpdate) -> WardrobeLook:
    look = await _owned(session, user_id, look_id)
    if body.name is not None:
        look.name = "".join(ch for ch in body.name if ch.isprintable()).strip() or look.name
    if body.items is not None:
        look.items = await _items(session, body.items, drop_missing=False)
    if body.clear_preview:
        look.preview_asset_id = None
    elif body.preview_try_on_id is not None:
        look.preview_asset_id = await _preview_asset(session, user_id, body.preview_try_on_id)
    await session.commit()
    await session.refresh(look)
    return look


async def delete_look(session: AsyncSession, user_id: uuid.UUID, look_id: uuid.UUID) -> None:
    look = await _owned(session, user_id, look_id)
    await session.delete(look)
    await session.commit()


async def import_looks(session: AsyncSession, user_id: uuid.UUID, looks: list[LookCreate]) -> list[WardrobeLook]:
    """Guest looks after sign-in: idempotent by ``clientRef``; variants that disappeared are skipped."""
    result = []
    for body in looks:
        try:
            look, _ = await create_look(session, user_id, body, drop_missing=True)
        except ValidationFailed:
            continue  # every item is gone — nothing to restore
        except ConflictError:
            break  # limit reached
        result.append(look)
    return result
