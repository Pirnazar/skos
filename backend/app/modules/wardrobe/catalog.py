"""Catalog for the fitting room: published products of the real catalog grouped into wardrobe roles.

Nothing is copied: every item is the regular storefront summary (live price, stock, variants and images per colour).
"""

from __future__ import annotations

import uuid

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.context import StoreContext
from app.modules.catalog import service as catalog
from app.modules.catalog.models import Category, Product, ProductStatus, ProductType
from app.modules.wardrobe.schemas import WardrobeCatalogOut, WardrobeItemOut
from app.modules.wardrobe.service import try_on_block_reason
from app.modules.wardrobe.settings import VirtualWardrobeSettings


def _role_condition(settings: VirtualWardrobeSettings, roles: list[str]):  # type: ignore[no-untyped-def]
    mapped_types = list(settings.product_type_roles)
    types = [code for code, role in settings.product_type_roles.items() if role in roles]
    categories = [slug for slug, role in settings.category_roles.items() if role in roles]
    return or_(
        ProductType.code.in_(types),
        and_(
            or_(Product.product_type_id.is_(None), ProductType.code.notin_(mapped_types)),
            Category.slug.in_(categories),
        ),
    )


async def list_items(
    session: AsyncSession,
    ctx: StoreContext,
    settings: VirtualWardrobeSettings,
    *,
    roles: list[str],
    ids: list[uuid.UUID],
    page: int,
    page_size: int,
) -> WardrobeCatalogOut:
    stmt = (
        select(Product.id)
        .join(Category, Category.id == Product.category_id)
        .outerjoin(ProductType, ProductType.id == Product.product_type_id)
        .where(Product.status == ProductStatus.published, _role_condition(settings, roles))
    )
    if ids:
        stmt = stmt.where(Product.id.in_(ids))
    total = int(await session.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    page_ids = (
        await session.scalars(
            stmt.order_by(Product.popularity.desc(), Product.created_at.desc(), Product.id)
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    ).all()
    products = await catalog.load_products(session, list(page_ids))
    stock = await catalog.availability(session, [v.id for p in products for v in p.variants])
    items = []
    for product in products:
        role, reason = try_on_block_reason(product, settings)
        if role is None:
            continue
        summary = catalog.summary_out(product, ctx, stock, image_limit=None)
        items.append(
            WardrobeItemOut(
                **summary.model_dump(), role=role, try_on_available=reason is None, try_on_unavailable_reason=reason
            )
        )
    return WardrobeCatalogOut(items=items, page=page, page_size=page_size, total=total)
