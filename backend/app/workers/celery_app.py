"""Celery worker + beat schedule. Business logic lives in services; tasks are thin async wrappers."""

from __future__ import annotations

from celery import Celery
from celery.schedules import crontab

import app.db.models  # complete mapper registry before any task runs
from app.core.config import get_settings
from app.core.logging import configure_logging

settings = get_settings()
configure_logging(settings.log_level, settings.log_json)

celery_app = Celery("skos", broker=settings.broker_url, include=["app.workers.tasks"])
celery_app.conf.update(
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    worker_prefetch_multiplier=1,
    task_time_limit=300,
    task_soft_time_limit=240,
    timezone="UTC",
    broker_connection_retry_on_startup=True,
    beat_schedule={
        "dispatch-notifications": {"task": "skos.dispatch_notifications", "schedule": 30.0},
        "expire-reservations": {"task": "skos.expire_reservations", "schedule": 60.0},
        "sync-pending-payments": {"task": "skos.sync_pending_payments", "schedule": 300.0},
        "apply-retention": {"task": "skos.apply_retention", "schedule": crontab(hour=0, minute=30)},
        "expire-try-on-data": {"task": "skos.expire_try_on_data", "schedule": 900.0},
    },
)
app = celery_app
