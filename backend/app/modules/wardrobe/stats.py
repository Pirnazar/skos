"""Usage statistics for the admin panel. Aggregates only — no photos, no per-customer lists."""

from __future__ import annotations

from datetime import timedelta

from sqlalchemy import distinct, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.orders.models import Order, OrderItem, OrderStatus
from app.modules.wardrobe.models import TryOnJob, TryOnStatus, WardrobeLook
from app.modules.wardrobe.providers import FashnProvider
from app.modules.wardrobe.schemas import AdminStatsOut
from app.modules.wardrobe.service import now_utc
from app.modules.wardrobe.settings import VirtualWardrobeSettings

NOT_SOLD = (OrderStatus.cancelled,)


async def _grouped(session: AsyncSession, column, since) -> dict[str, int]:  # type: ignore[no-untyped-def]
    rows = await session.execute(
        select(column, func.count()).where(TryOnJob.created_at >= since, column.is_not(None)).group_by(column)
    )
    return {str(key): int(count) for key, count in rows.all()}


async def usage(session: AsyncSession, settings: VirtualWardrobeSettings, days: int) -> AdminStatsOut:
    since = now_utc() - timedelta(days=days)
    by_status = await _grouped(session, TryOnJob.status, since)
    total = sum(by_status.values())
    completed = by_status.get(TryOnStatus.completed, 0) + by_status.get(TryOnStatus.expired, 0)
    failed = by_status.get(TryOnStatus.failed, 0)
    avg_duration = await session.scalar(
        select(func.avg(func.extract("epoch", TryOnJob.finished_at - TryOnJob.started_at))).where(
            TryOnJob.created_at >= since, TryOnJob.finished_at.is_not(None), TryOnJob.started_at.is_not(None)
        )
    )
    credits = await session.scalar(
        select(func.coalesce(func.sum(TryOnJob.credits_used), 0)).where(TryOnJob.created_at >= since)
    )
    users = await session.scalar(select(func.count(distinct(TryOnJob.user_id))).where(TryOnJob.created_at >= since))
    looks = await session.scalar(select(func.count()).select_from(WardrobeLook).where(WardrobeLook.created_at >= since))
    look_users = await session.scalar(
        select(func.count(distinct(WardrobeLook.user_id))).where(WardrobeLook.created_at >= since)
    )
    # Conversion: the customer later ordered exactly the variant they tried on (same account).
    ordered = await session.scalar(
        select(func.count(distinct(TryOnJob.user_id)))
        .select_from(TryOnJob)
        .join(Order, Order.user_id == TryOnJob.user_id)
        .join(OrderItem, OrderItem.order_id == Order.id)
        .where(
            TryOnJob.created_at >= since,
            TryOnJob.status.in_([TryOnStatus.completed, TryOnStatus.expired, TryOnStatus.deleted]),
            OrderItem.variant_id == TryOnJob.variant_id,
            Order.created_at >= TryOnJob.created_at,
            Order.status.notin_(NOT_SOLD),
        )
    )
    active = await session.scalar(
        select(func.count())
        .select_from(TryOnJob)
        .where(TryOnJob.status.in_([TryOnStatus.pending, TryOnStatus.processing]))
    )
    finished = completed + failed
    return AdminStatsOut(
        days=days,
        jobs_total=total,
        by_status=by_status,
        by_error=await _grouped(session, TryOnJob.error_code, since),
        by_role=await _grouped(session, TryOnJob.role, since),
        success_rate=round(completed / finished, 3) if finished else None,
        avg_duration_seconds=round(float(avg_duration), 1) if avg_duration is not None else None,
        credits_used=int(credits or 0),
        unique_users=int(users or 0),
        looks_created=int(looks or 0),
        users_with_looks=int(look_users or 0),
        try_on_users_ordered=int(ordered or 0),
        conversion_rate=round((ordered or 0) / users, 3) if users else None,
        provider_configured=FashnProvider().unavailable_reason() is None,
        active_jobs=int(active or 0),
    )
