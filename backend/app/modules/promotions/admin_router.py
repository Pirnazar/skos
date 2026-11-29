import uuid
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Response, status
from pydantic import Field, model_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError, NotFoundError, ValidationFailed
from app.core.schemas import CamelModel, Page
from app.db.session import get_session
from app.db.utils import escape_like, paginate
from app.modules.admin.audit import Actor, diff, record, snapshot
from app.modules.auth.deps import require
from app.modules.auth.permissions import P
from app.modules.catalog.models import Category, Product
from app.modules.promotions.models import Promotion, PromotionCategory, PromotionProduct, PromotionRedemption
from app.modules.promotions.service import normalize_code

router = APIRouter(prefix="/promotions", tags=["admin: promotions"])
FIELDS = [
    "code",
    "name",
    "description",
    "kind",
    "value",
    "currency",
    "min_order_amount",
    "max_discount_amount",
    "scope",
    "usage_limit",
    "per_customer_limit",
    "starts_at",
    "ends_at",
    "is_active",
]


class PromotionIn(CamelModel):
    code: str = Field(min_length=3, max_length=40, pattern=r"^[A-Za-z0-9_-]+$")
    name: str = Field(max_length=120)
    description: str = Field("", max_length=500)
    kind: Literal["percent", "fixed"]
    value: int = Field(gt=0, description="Процент (1–100) или сумма в минорных единицах")
    currency: Literal["RUB", "TMT"] | None = None
    min_order_amount: int | None = Field(None, ge=0)
    max_discount_amount: int | None = Field(None, gt=0)
    scope: Literal["all", "categories", "products"] = "all"
    category_ids: list[uuid.UUID] = []
    product_ids: list[uuid.UUID] = []
    usage_limit: int | None = Field(None, gt=0)
    per_customer_limit: int | None = Field(1, gt=0, description="null — без ограничения на покупателя")
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    is_active: bool = True

    @model_validator(mode="after")
    def _rules(self):  # type: ignore[no-untyped-def]
        if self.kind == "percent" and self.value > 100:
            raise ValueError("percentAbove100")
        if self.kind == "fixed" and self.currency is None:
            raise ValueError("currencyRequiredForFixed")
        if (self.min_order_amount or self.max_discount_amount) and self.currency is None:
            raise ValueError("currencyRequiredForAmounts")
        if self.starts_at and self.ends_at and self.ends_at <= self.starts_at:
            raise ValueError("endsBeforeStarts")
        if self.scope == "categories" and not self.category_ids:
            raise ValueError("categoryIdsRequired")
        if self.scope == "products" and not self.product_ids:
            raise ValueError("productIdsRequired")
        return self


class PromotionPatch(CamelModel):
    name: str | None = Field(None, max_length=120)
    description: str | None = Field(None, max_length=500)
    is_active: bool | None = None
    usage_limit: int | None = Field(None, gt=0)
    ends_at: datetime | None = None


class PromotionOut(CamelModel):
    id: uuid.UUID
    code: str
    name: str
    description: str
    kind: str
    value: int
    currency: str | None
    min_order_amount: int | None
    max_discount_amount: int | None
    scope: str
    category_ids: list[uuid.UUID]
    product_ids: list[uuid.UUID]
    usage_limit: int | None
    usage_count: int
    per_customer_limit: int | None
    starts_at: datetime | None
    ends_at: datetime | None
    is_active: bool
    created_at: datetime


async def _links(session: AsyncSession, promo: Promotion, body: PromotionIn) -> None:
    if body.category_ids:
        found = (await session.scalars(select(Category.id).where(Category.id.in_(body.category_ids)))).all()
        if len(found) != len(set(body.category_ids)):
            raise ValidationFailed("Категория не найдена", field_errors={"categoryIds": ["not_found"]})
    if body.product_ids:
        found = (await session.scalars(select(Product.id).where(Product.id.in_(body.product_ids)))).all()
        if len(found) != len(set(body.product_ids)):
            raise ValidationFailed("Товар не найден", field_errors={"productIds": ["not_found"]})
    promo.category_links = (
        [PromotionCategory(category_id=c) for c in dict.fromkeys(body.category_ids)]
        if body.scope == "categories"
        else []
    )
    promo.product_links = (
        [PromotionProduct(product_id=p) for p in dict.fromkeys(body.product_ids)] if body.scope == "products" else []
    )


@router.get("", response_model=Page[PromotionOut])
async def list_promotions(
    q: Annotated[str | None, Query(max_length=40)] = None,
    active: bool | None = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=200)] = 50,
    session: AsyncSession = Depends(get_session),
    _: Actor = Depends(require(P.promotions_read)),
):
    stmt = select(Promotion)
    if q:
        stmt = stmt.where(Promotion.code.ilike(f"%{escape_like(q)}%"))
    if active is not None:
        stmt = stmt.where(Promotion.is_active.is_(active))
    items, total = await paginate(session, stmt.order_by(Promotion.created_at.desc()), page, page_size)
    return Page(items=[PromotionOut.model_validate(p) for p in items], page=page, page_size=page_size, total=total)


@router.post("", response_model=PromotionOut, status_code=status.HTTP_201_CREATED)
async def create_promotion(
    body: PromotionIn, session: AsyncSession = Depends(get_session), actor: Actor = Depends(require(P.promotions_write))
):
    code = normalize_code(body.code)
    if await session.scalar(select(Promotion.id).where(func.upper(Promotion.code) == code)):
        raise ConflictError("Промокод уже существует", code="promo_code_taken")
    promo = Promotion(
        **body.model_dump(exclude={"category_ids", "product_ids", "code"}),
        code=code,
        category_links=[],
        product_links=[],
    )
    await _links(session, promo, body)
    session.add(promo)
    await session.flush()
    await record(
        session,
        actor,
        "promotion.create",
        entity_type="promotion",
        entity_id=promo.id,
        changes={"created": body.model_dump(mode="json")},
    )
    await session.commit()
    return PromotionOut.model_validate(promo)


@router.get("/{promotion_id}", response_model=PromotionOut)
async def get_promotion(
    promotion_id: uuid.UUID,
    session: AsyncSession = Depends(get_session),
    _: Actor = Depends(require(P.promotions_read)),
):
    promo = await session.get(Promotion, promotion_id)
    if promo is None:
        raise NotFoundError("Промокод не найден")
    return PromotionOut.model_validate(promo)


@router.put(
    "/{promotion_id}",
    response_model=PromotionOut,
    summary="Полное изменение условий (если промокод ещё не использован)",
)
async def replace_promotion(
    promotion_id: uuid.UUID,
    body: PromotionIn,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.promotions_write)),
):
    promo = await session.scalar(select(Promotion).where(Promotion.id == promotion_id).with_for_update())
    if promo is None:
        raise NotFoundError("Промокод не найден")
    if promo.usage_count > 0 and (
        body.kind != promo.kind or body.value != promo.value or normalize_code(body.code) != promo.code
    ):
        raise ConflictError(
            "Код и размер скидки использованного промокода менять нельзя — создайте новый", code="promotion_in_use"
        )
    before = snapshot(promo, FIELDS)
    for key, value in body.model_dump(exclude={"category_ids", "product_ids", "code"}).items():
        setattr(promo, key, value)
    promo.code = normalize_code(body.code)
    if promo.usage_limit is not None and promo.usage_limit < promo.usage_count:
        raise ValidationFailed("Лимит меньше числа использований", field_errors={"usageLimit": ["below_usage"]})
    await _links(session, promo, body)
    await record(
        session,
        actor,
        "promotion.update",
        entity_type="promotion",
        entity_id=promo.id,
        changes=diff(before, snapshot(promo, FIELDS)),
    )
    await session.commit()
    return PromotionOut.model_validate(promo)


@router.patch("/{promotion_id}", response_model=PromotionOut, summary="Включить/выключить, изменить лимит или срок")
async def patch_promotion(
    promotion_id: uuid.UUID,
    body: PromotionPatch,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.promotions_write)),
):
    promo = await session.scalar(select(Promotion).where(Promotion.id == promotion_id).with_for_update())
    if promo is None:
        raise NotFoundError("Промокод не найден")
    before = snapshot(promo, FIELDS)
    for key, value in body.model_dump(exclude_unset=True).items():
        setattr(promo, key, value)
    if promo.usage_limit is not None and promo.usage_limit < promo.usage_count:
        raise ValidationFailed("Лимит меньше числа использований", field_errors={"usageLimit": ["below_usage"]})
    await record(
        session,
        actor,
        "promotion.update",
        entity_type="promotion",
        entity_id=promo.id,
        changes=diff(before, snapshot(promo, FIELDS)),
    )
    await session.commit()
    return PromotionOut.model_validate(promo)


@router.delete("/{promotion_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_promotion(
    promotion_id: uuid.UUID,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.promotions_write)),
):
    promo = await session.get(Promotion, promotion_id)
    if promo is None:
        raise NotFoundError("Промокод не найден")
    used = await session.scalar(
        select(PromotionRedemption.id).where(PromotionRedemption.promotion_id == promo.id).limit(1)
    )
    if used:
        raise ConflictError("Промокод использовался в заказах — отключите его вместо удаления", code="promotion_in_use")
    await session.delete(promo)
    await record(session, actor, "promotion.delete", entity_type="promotion", entity_id=promotion_id)
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
