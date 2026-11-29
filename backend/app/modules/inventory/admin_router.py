import uuid
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import Field, model_validator
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import NotFoundError
from app.core.schemas import CamelModel, Page
from app.db.session import get_session
from app.db.utils import escape_like, paginate
from app.modules.admin.audit import Actor, record
from app.modules.admin.crud import crud_router
from app.modules.auth.deps import require
from app.modules.auth.permissions import P
from app.modules.catalog.models import Color, Product, ProductVariant, Size
from app.modules.inventory import service
from app.modules.inventory.models import (
    Inventory,
    InventoryMovement,
    InventoryReservation,
    MovementReason,
    Warehouse,
)

router = APIRouter(prefix="/inventory", tags=["admin: inventory"])


class StockRow(CamelModel):
    inventory_id: uuid.UUID | None
    variant_id: uuid.UUID
    product_id: uuid.UUID
    product_name: str
    sku: str
    color: str
    size: str
    warehouse_code: str | None
    on_hand: int
    reserved: int
    available: int
    low_stock_threshold: int
    is_low: bool


class AdjustmentIn(CamelModel):
    variant_id: uuid.UUID
    warehouse_id: uuid.UUID | None = None
    delta: int | None = Field(None, ge=-100_000, le=100_000, description="Изменение остатка (+ приход, − списание)")
    on_hand: int | None = Field(None, ge=0, le=1_000_000, description="Установить фактический остаток (инвентаризация)")
    reason: Literal["receipt", "adjustment", "inventory_count", "damage"]
    comment: str = Field(min_length=3, max_length=500, description="Причина корректировки — обязательна")

    @model_validator(mode="after")
    def _one_of(self):  # type: ignore[no-untyped-def]
        if (self.delta is None) == (self.on_hand is None):
            raise ValueError("deltaOrOnHand")
        return self


class AdjustmentBatch(CamelModel):
    adjustments: list[AdjustmentIn] = Field(min_length=1, max_length=500)


class MovementOut(CamelModel):
    id: uuid.UUID
    variant_id: uuid.UUID
    sku: str
    delta_on_hand: int
    delta_reserved: int
    on_hand_after: int
    reserved_after: int
    reason: str
    comment: str
    order_id: uuid.UUID | None
    return_id: uuid.UUID | None
    actor_user_id: uuid.UUID | None
    created_at: datetime


class ReservationOut(CamelModel):
    id: uuid.UUID
    order_id: uuid.UUID
    variant_id: uuid.UUID
    sku: str
    quantity: int
    status: str
    expires_at: datetime | None
    created_at: datetime


class ThresholdIn(CamelModel):
    low_stock_threshold: int | None = Field(None, ge=0, le=10_000)


def _stock_query():  # type: ignore[no-untyped-def]
    return (
        select(ProductVariant, Product, Color, Size, Inventory, Warehouse)
        .join(Product, Product.id == ProductVariant.product_id)
        .join(Color, Color.id == ProductVariant.color_id)
        .join(Size, Size.id == ProductVariant.size_id)
        .outerjoin(Inventory, Inventory.variant_id == ProductVariant.id)
        .outerjoin(Warehouse, Warehouse.id == Inventory.warehouse_id)
    )


def _row(variant, product, color, size, inv, warehouse) -> StockRow:  # type: ignore[no-untyped-def]
    threshold = (
        inv.low_stock_threshold if inv and inv.low_stock_threshold is not None else get_settings().low_stock_threshold
    )
    on_hand, reserved = (inv.on_hand, inv.reserved) if inv else (0, 0)
    return StockRow(
        inventory_id=inv.id if inv else None,
        variant_id=variant.id,
        product_id=product.id,
        product_name=product.name,
        sku=variant.sku,
        color=color.name,
        size=size.label,
        warehouse_code=warehouse.code if warehouse else None,
        on_hand=on_hand,
        reserved=reserved,
        available=on_hand - reserved,
        low_stock_threshold=threshold,
        is_low=on_hand - reserved <= threshold,
    )


@router.get("", response_model=Page[StockRow], summary="Остатки по вариантам")
async def list_stock(
    q: Annotated[str | None, Query(max_length=100)] = None,
    stock: Literal["all", "low", "out"] = "all",
    product_id: uuid.UUID | None = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=500)] = 100,
    session: AsyncSession = Depends(get_session),
    _: Actor = Depends(require(P.inventory_read)),
):
    stmt = _stock_query()
    if q:
        like = f"%{escape_like(q)}%"
        stmt = stmt.where(or_(ProductVariant.sku.ilike(like), Product.name.ilike(like)))
    if product_id:
        stmt = stmt.where(Product.id == product_id)
    available = func.coalesce(Inventory.on_hand - Inventory.reserved, 0)
    if stock == "out":
        stmt = stmt.where(available <= 0)
    elif stock == "low":
        stmt = stmt.where(available <= func.coalesce(Inventory.low_stock_threshold, get_settings().low_stock_threshold))
    stmt = stmt.order_by(available.asc(), ProductVariant.sku)
    total = await session.scalar(select(func.count()).select_from(stmt.order_by(None).subquery())) or 0
    rows = (await session.execute(stmt.limit(page_size).offset((page - 1) * page_size))).all()
    return Page(items=[_row(*r) for r in rows], page=page, page_size=page_size, total=total)


@router.post("/adjustments", response_model=list[StockRow], summary="Корректировка остатков (атомарно, с причиной)")
async def adjust(
    body: AdjustmentBatch,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.inventory_write)),
):
    variant_ids = sorted({a.variant_id for a in body.adjustments})
    found = set((await session.scalars(select(ProductVariant.id).where(ProductVariant.id.in_(variant_ids)))).all())
    missing = [str(v) for v in variant_ids if v not in found]
    if missing:
        raise NotFoundError("Вариант не найден", details={"variantIds": missing})
    # Deterministic order → no deadlocks between concurrent batches; whole batch is one transaction.
    for adj in sorted(body.adjustments, key=lambda a: a.variant_id):
        inv = await service.adjust(
            session,
            variant_id=adj.variant_id,
            warehouse_id=adj.warehouse_id,
            delta=adj.delta,
            set_on_hand=adj.on_hand,
            reason=MovementReason(adj.reason),
            comment=adj.comment,
            actor_user_id=actor.user_id,
        )
        await record(
            session,
            actor,
            "inventory.adjust",
            entity_type="product_variant",
            entity_id=adj.variant_id,
            changes={
                "delta": adj.delta,
                "onHand": adj.on_hand,
                "reason": adj.reason,
                "comment": adj.comment,
                "onHandAfter": inv.on_hand,
            },
        )
    await session.commit()
    rows = (await session.execute(_stock_query().where(ProductVariant.id.in_(variant_ids)))).all()
    return [_row(*r) for r in rows]


@router.patch("/{inventory_id}", response_model=StockRow, summary="Порог «мало на складе»")
async def set_threshold(
    inventory_id: uuid.UUID,
    body: ThresholdIn,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.inventory_write)),
):
    inv = await session.get(Inventory, inventory_id)
    if inv is None:
        raise NotFoundError("Запись склада не найдена")
    inv.low_stock_threshold = body.low_stock_threshold
    await record(
        session,
        actor,
        "inventory.threshold",
        entity_type="inventory",
        entity_id=inv.id,
        changes={"lowStockThreshold": body.low_stock_threshold},
    )
    await session.commit()
    row = (await session.execute(_stock_query().where(Inventory.id == inventory_id))).one()
    return _row(*row)


@router.get("/movements", response_model=Page[MovementOut], summary="История движения остатков")
async def movements(
    variant_id: uuid.UUID | None = None,
    order_id: uuid.UUID | None = None,
    reason: MovementReason | None = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=500)] = 100,
    session: AsyncSession = Depends(get_session),
    _: Actor = Depends(require(P.inventory_read)),
):
    stmt = select(InventoryMovement, ProductVariant.sku).join(
        ProductVariant, ProductVariant.id == InventoryMovement.variant_id
    )
    if variant_id:
        stmt = stmt.where(InventoryMovement.variant_id == variant_id)
    if order_id:
        stmt = stmt.where(InventoryMovement.order_id == order_id)
    if reason:
        stmt = stmt.where(InventoryMovement.reason == reason)
    total = await session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = (
        await session.execute(
            stmt.order_by(InventoryMovement.created_at.desc()).limit(page_size).offset((page - 1) * page_size)
        )
    ).all()
    return Page(
        items=[
            MovementOut(**{c: getattr(m, c) for c in MovementOut.model_fields if c != "sku"}, sku=sku)
            for m, sku in rows
        ],
        page=page,
        page_size=page_size,
        total=total,
    )


@router.get("/reservations", response_model=Page[ReservationOut])
async def reservations(
    status_: Annotated[Literal["active", "released", "consumed", "expired"] | None, Query(alias="status")] = "active",
    order_id: uuid.UUID | None = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=500)] = 100,
    session: AsyncSession = Depends(get_session),
    _: Actor = Depends(require(P.inventory_read)),
):
    stmt = select(InventoryReservation, ProductVariant.sku).join(
        ProductVariant, ProductVariant.id == InventoryReservation.variant_id
    )
    if status_:
        stmt = stmt.where(InventoryReservation.status == status_)
    if order_id:
        stmt = stmt.where(InventoryReservation.order_id == order_id)
    total = await session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = (
        await session.execute(
            stmt.order_by(InventoryReservation.created_at.desc()).limit(page_size).offset((page - 1) * page_size)
        )
    ).all()
    return Page(
        items=[
            ReservationOut(**{c: getattr(r, c) for c in ReservationOut.model_fields if c != "sku"}, sku=sku)
            for r, sku in rows
        ],
        page=page,
        page_size=page_size,
        total=total,
    )


class WarehouseIn(CamelModel):
    code: str = Field(max_length=40, pattern=r"^[a-z0-9_-]+$")
    name: str = Field(max_length=120)
    address: str = Field("", max_length=300)
    is_active: bool = True


class WarehouseUpdate(CamelModel):
    name: str | None = Field(None, max_length=120)
    address: str | None = Field(None, max_length=300)
    is_active: bool | None = None


class WarehouseOut(CamelModel):
    id: uuid.UUID
    code: str
    name: str
    address: str
    is_default: bool
    is_active: bool


warehouses_router = crud_router(
    prefix="/warehouses",
    tag="admin: inventory",
    model=Warehouse,
    entity="warehouse",
    create_schema=WarehouseIn,
    update_schema=WarehouseUpdate,
    out_schema=WarehouseOut,
    read_perm=P.inventory_read,
    write_perm=P.inventory_write,
    order_by=[Warehouse.code],
    allow_delete=False,
)

_ = paginate
