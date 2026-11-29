from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.db.session import create_engine
from app.workers.celery_app import celery_app

logger = logging.getLogger("skos.worker")


def run(job: Callable[[AsyncSession], Awaitable[Any]]) -> Any:
    """Each task gets its own event loop and a NullPool engine (asyncpg connections are loop-bound)."""

    async def _main() -> Any:
        engine = create_engine(null_pool=True)
        try:
            async with async_sessionmaker(engine, expire_on_commit=False)() as session:
                return await job(session)
        finally:
            await engine.dispose()

    return asyncio.run(_main())


@celery_app.task(name="skos.dispatch_notifications")
def dispatch_notifications() -> int:
    from app.modules.notifications.service import dispatch_pending

    return run(dispatch_pending)


@celery_app.task(name="skos.expire_reservations")
def expire_reservations() -> int:
    from app.modules.orders.service import expire_unpaid

    expired = run(expire_unpaid)
    if expired:
        logger.info("reservations_expired", extra={"orders": expired})
    return expired


@celery_app.task(name="skos.sync_pending_payments")
def sync_pending_payments() -> int:
    from app.modules.payments.service import sync_pending

    return run(sync_pending)


@celery_app.task(name="skos.apply_retention")
def apply_retention() -> dict:
    from app.modules.compliance.service import apply_retention as job

    stats = run(job)
    logger.info("retention_applied", extra={"stats": stats})
    return stats


@celery_app.task(
    name="skos.run_try_on",
    bind=True,
    max_retries=90,
    acks_late=True,
    # Polling takes at most TRY_ON_JOB_TIMEOUT_SECONDS (default 180 s); the limits leave room for storing the result.
    soft_time_limit=900,
    time_limit=960,
)
def run_try_on(self, job_id: str) -> str:  # type: ignore[no-untyped-def]
    import uuid

    from app.modules.wardrobe.service import run_job

    outcome = run(lambda session: run_job(session, uuid.UUID(job_id)))
    if outcome == "deferred":
        # All concurrency slots are busy: try again shortly (job stays "pending" for the customer).
        raise self.retry(countdown=5)
    return outcome


@celery_app.task(name="skos.expire_try_on_data")
def expire_try_on_data() -> dict:
    from app.modules.wardrobe.service import expire_data

    stats = run(expire_data)
    if any(stats.values()):
        logger.info("try_on_retention_applied", extra={"stats": stats})
    return stats
