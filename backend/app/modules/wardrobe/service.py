"""AI try-on: private photo storage, consent, quotas, idempotent job creation and the asynchronous job runner.

Job lifecycle (``TRANSITIONS``)::

    pending ──▶ processing ──▶ completed ──▶ expired | deleted
       │             └───────▶ failed ────▶ expired | deleted
       └──▶ failed | deleted

* creation validates consent → availability → ownership → variant/category → quotas, then commits ``pending``;
* the runner (Celery task, or an in-process task in development) takes a concurrency slot under a PostgreSQL advisory
  lock, submits once (the provider job ID is stored, so a redelivered task resumes polling instead of paying twice),
  polls with backoff until the deadline and stores the result privately;
* failures that are not the customer's fault are refunded to the daily quota.
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import io
import logging
import time
import uuid
from collections.abc import Awaitable, Callable, Iterator
from datetime import UTC, datetime, timedelta

from PIL import Image
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import get_settings
from app.core.errors import (
    ConflictError,
    ForbiddenError,
    IntegrationNotConfigured,
    NotFoundError,
    RateLimited,
    ValidationFailed,
)
from app.integrations.storage import get_storage
from app.modules.catalog.models import Product, ProductImage, ProductStatus, ProductVariant, VariantStatus
from app.modules.media.service import process_image
from app.modules.wardrobe.models import (
    TryOnAsset,
    TryOnAssetKind,
    TryOnConsent,
    TryOnJob,
    TryOnStatus,
    WardrobeLook,
)
from app.modules.wardrobe.providers import ProviderError, ProviderStatus, TryOnInput, get_provider
from app.modules.wardrobe.providers.base import ERROR_USER_FAULT
from app.modules.wardrobe.schemas import AssetOut, ConsentOut, QuotaOut, TryOnOut
from app.modules.wardrobe.settings import VirtualWardrobeSettings, provider_category, role_for

logger = logging.getLogger("skos.try_on")

ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"]
MIN_PHOTO_SIDE = 384
MAX_STORED_SIDE = 2048
MAX_ACTIVE_JOBS_PER_USER = 3
SLOT_LOCK_KEY = 0x534B4F53  # "SKOS" — advisory lock guarding the concurrency slots
S = TryOnStatus
TRANSITIONS: dict[str, set[str]] = {
    S.pending: {S.processing, S.failed, S.deleted},
    S.processing: {S.completed, S.failed},
    S.completed: {S.expired, S.deleted},
    S.failed: {S.expired, S.deleted},
    S.expired: {S.deleted},
    S.deleted: set(),
}


def now_utc() -> datetime:
    return datetime.now(UTC)


def transition(job: TryOnJob, to: TryOnStatus) -> None:
    if to not in TRANSITIONS[TryOnStatus(job.status)]:
        raise ConflictError(
            "Недопустимый переход статуса примерки",
            code="invalid_status_transition",
            details={"from": job.status, "to": to.value},
        )
    job.status = to.value


def ip_key(ip: str | None) -> str | None:
    if not ip:
        return None
    return hmac.new(get_settings().secret_key.encode(), f"try-on-ip:{ip}".encode(), hashlib.sha256).hexdigest()


# ── Signed links to private files ────────────────────────────────────────────


def _signature(asset_id: uuid.UUID, expires: int) -> str:
    message = f"try-on-file:{asset_id}:{expires}".encode()
    return hmac.new(get_settings().secret_key.encode(), message, hashlib.sha256).hexdigest()[:40]


def signed_path(asset_id: uuid.UUID, ttl: int | None = None) -> str:
    """Relative to the virtual-wardrobe namespace; the BFF serves it as /api/virtual-wardrobe/<path>."""
    expires = int(time.time()) + (ttl or get_settings().try_on_signed_url_ttl_seconds)
    return f"files/{asset_id}?exp={expires}&sig={_signature(asset_id, expires)}"


def verify_signature(asset_id: uuid.UUID, expires: int, signature: str) -> bool:
    if expires < int(time.time()):
        return False
    return hmac.compare_digest(_signature(asset_id, expires), signature)


async def read_signed_file(session: AsyncSession, asset_id: uuid.UUID, expires: int, signature: str) -> bytes:
    if not verify_signature(asset_id, expires, signature):
        raise ForbiddenError("Ссылка недействительна или устарела", code="link_expired")
    asset = await session.get(TryOnAsset, asset_id)
    if asset is None or asset.expires_at <= now_utc():
        raise NotFoundError("Файл удалён", code="file_expired")
    data = await get_storage().get_private(asset.storage_key)
    if data is None:
        raise NotFoundError("Файл удалён", code="file_expired")
    return data


# ── Availability ─────────────────────────────────────────────────────────────


def availability(settings: VirtualWardrobeSettings) -> tuple[bool, str | None]:
    if not settings.enabled:
        return False, "disabled"
    reason = get_provider(settings.provider).unavailable_reason()
    if reason:
        return False, reason
    if not get_storage().private_configured():
        return False, "storage_not_configured"
    return True, None


# ── Photos ───────────────────────────────────────────────────────────────────


def _encode_jpeg(image: Image.Image, max_side: int = MAX_STORED_SIDE, quality: int = 92) -> tuple[bytes, int, int]:
    """Re-encode without EXIF/GPS/ICC payloads. Downscales only when larger than ``max_side``; aspect ratio kept."""
    copy = image.convert("RGB")
    if max(copy.size) > max_side:
        copy.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    copy.save(out, format="JPEG", quality=quality, optimize=True)
    return out.getvalue(), copy.width, copy.height


def asset_out(asset: TryOnAsset) -> AssetOut:
    return AssetOut(
        id=asset.id, url=signed_path(asset.id), width=asset.width, height=asset.height, expires_at=asset.expires_at
    )


async def store_original(
    session: AsyncSession, user_id: uuid.UUID, data: bytes, content_type: str | None, settings: VirtualWardrobeSettings
) -> TryOnAsset:
    storage = get_storage()
    if not storage.private_configured():
        raise IntegrationNotConfigured("Приватное хранилище не настроено", code="storage_not_configured")
    if len(data) > settings.max_upload_bytes:
        raise ValidationFailed(
            "Файл слишком большой", code="file_too_large", details={"maxBytes": settings.max_upload_bytes}
        )
    image, _ = process_image(data, content_type)  # MIME = real format, dimensions, EXIF orientation applied
    if min(image.size) < MIN_PHOTO_SIDE:
        raise ValidationFailed("Фото слишком маленькое", code="photo_too_small", details={"minSide": MIN_PHOTO_SIDE})
    payload, width, height = _encode_jpeg(image)
    now = now_utc()
    key = f"try-on/{user_id}/{now:%Y%m%d}/{uuid.uuid4().hex}.jpg"
    await storage.put_private(key, payload, "image/jpeg")
    asset = TryOnAsset(
        user_id=user_id,
        kind=TryOnAssetKind.original.value,
        storage_key=key,
        content_type="image/jpeg",
        width=width,
        height=height,
        size_bytes=len(payload),
        expires_at=now + timedelta(days=settings.retention_days),
    )
    session.add(asset)
    await session.commit()
    return asset


async def _delete_asset_row(session: AsyncSession, asset: TryOnAsset) -> None:
    await get_storage().delete_private(asset.storage_key)
    await session.delete(asset)


async def _discard_job_files(session: AsyncSession, job: TryOnJob, to: TryOnStatus) -> None:
    if job.result_asset_id:
        result = await session.get(TryOnAsset, job.result_asset_id)
        if result is not None:
            await _delete_asset_row(session, result)
        job.result_asset_id = None
    if job.status != to.value:
        transition(job, to)


async def delete_original(session: AsyncSession, user_id: uuid.UUID, asset_id: uuid.UUID) -> None:
    """Deletes the photo and every result generated from it."""
    asset = await session.get(TryOnAsset, asset_id)
    if asset is None or asset.user_id != user_id or asset.kind != TryOnAssetKind.original:
        raise NotFoundError("Фото не найдено", code="photo_not_found")
    jobs = (await session.scalars(select(TryOnJob).where(TryOnJob.original_asset_id == asset_id))).all()
    if any(j.status == S.processing for j in jobs):
        raise ConflictError("Фото используется в примерке, которая ещё выполняется", code="job_in_progress")
    for job in jobs:
        await _discard_job_files(session, job, S.deleted)
        job.original_asset_id = None
    await session.flush()
    await _delete_asset_row(session, asset)
    await session.commit()


# ── Consent ──────────────────────────────────────────────────────────────────


async def _active_consent(session: AsyncSession, user_id: uuid.UUID) -> TryOnConsent | None:
    return await session.scalar(
        select(TryOnConsent)
        .where(TryOnConsent.user_id == user_id, TryOnConsent.revoked_at.is_(None))
        .order_by(TryOnConsent.granted_at.desc())
        .limit(1)
    )


async def consent_state(session: AsyncSession, user_id: uuid.UUID, settings: VirtualWardrobeSettings) -> ConsentOut:
    consent = await _active_consent(session, user_id)
    granted = consent is not None and consent.terms_version == settings.consent_version
    return ConsentOut(
        granted=granted,
        terms_version=consent.terms_version if consent else None,
        current_version=settings.consent_version,
        granted_at=consent.granted_at if consent else None,
    )


async def grant_consent(
    session: AsyncSession,
    user_id: uuid.UUID,
    version: str,
    settings: VirtualWardrobeSettings,
    user_agent: str | None,
) -> ConsentOut:
    if version != settings.consent_version:
        raise ConflictError(
            "Текст согласия обновился, ознакомьтесь с новой версией",
            code="consent_version_mismatch",
            details={"currentVersion": settings.consent_version},
        )
    current = await _active_consent(session, user_id)
    if current is None or current.terms_version != version:
        if current is not None:
            current.revoked_at = now_utc()
        session.add(TryOnConsent(user_id=user_id, terms_version=version, user_agent=(user_agent or "")[:300] or None))
        await session.commit()
    return await consent_state(session, user_id, settings)


async def revoke_consent(session: AsyncSession, user_id: uuid.UUID) -> None:
    """Withdrawal stops processing and erases the photos and results that were collected under the consent."""
    await session.execute(
        update(TryOnConsent)
        .where(TryOnConsent.user_id == user_id, TryOnConsent.revoked_at.is_(None))
        .values(revoked_at=now_utc())
    )
    await erase_files(session, user_id)
    await session.commit()


async def erase_files(session: AsyncSession, user_id: uuid.UUID) -> int:
    """Deletes all try-on files of a user (consent withdrawal, account deletion). Jobs keep anonymous metadata."""
    jobs = (await session.scalars(select(TryOnJob).where(TryOnJob.user_id == user_id))).all()
    for job in jobs:
        if job.status in (S.pending, S.processing):
            # The runner checks the status before storing a result; nothing is kept for a withdrawn consent.
            job.status = S.failed.value
            job.error_code = "consent_revoked"
            job.quota_refunded = True
            job.finished_at = now_utc()
        job.result_asset_id = None
        job.original_asset_id = None
        if job.status in (S.completed, S.failed, S.expired):
            transition(job, S.deleted)
    await session.flush()
    assets = (await session.scalars(select(TryOnAsset).where(TryOnAsset.user_id == user_id))).all()
    for asset in assets:
        await _delete_asset_row(session, asset)
    await session.flush()
    return len(assets)


async def erase_user_data(session: AsyncSession, user_id: uuid.UUID) -> None:
    """Account deletion (152-ФЗ): files, looks and consents. Commit is left to the caller."""
    await session.execute(
        update(TryOnConsent)
        .where(TryOnConsent.user_id == user_id, TryOnConsent.revoked_at.is_(None))
        .values(revoked_at=now_utc())
    )
    await erase_files(session, user_id)
    for look in (await session.scalars(select(WardrobeLook).where(WardrobeLook.user_id == user_id))).all():
        await session.delete(look)


async def export_user_data(session: AsyncSession, user_id: uuid.UUID) -> dict:
    """Data-subject access request. Images themselves are not embedded; their existence and terms are listed."""
    consents = (await session.scalars(select(TryOnConsent).where(TryOnConsent.user_id == user_id))).all()
    jobs = (await session.scalars(select(TryOnJob).where(TryOnJob.user_id == user_id))).all()
    looks_ = (await session.scalars(select(WardrobeLook).where(WardrobeLook.user_id == user_id))).all()
    return {
        "consents": [
            {
                "termsVersion": c.terms_version,
                "grantedAt": c.granted_at.isoformat(),
                "revokedAt": c.revoked_at.isoformat() if c.revoked_at else None,
            }
            for c in consents
        ],
        "tryOns": [
            {
                "createdAt": j.created_at.isoformat(),
                "status": j.status,
                "provider": j.provider,
                "variantId": str(j.variant_id) if j.variant_id else None,
                "photoStored": j.original_asset_id is not None,
                "resultStored": j.result_asset_id is not None,
                "expiresAt": j.expires_at.isoformat(),
            }
            for j in jobs
        ],
        "looks": [
            {
                "name": look.name,
                "variantIds": [str(i.variant_id) for i in look.items],
                "createdAt": look.created_at.isoformat(),
            }
            for look in looks_
        ],
    }


# ── Jobs ─────────────────────────────────────────────────────────────────────


def pick_garment_image(product: Product, variant: ProductVariant) -> ProductImage | None:
    images = sorted(product.images, key=lambda i: (not i.is_primary, i.sort_order))
    for match in (
        lambda i: i.color_id == variant.color_id,
        lambda i: i.color_id is None,
        lambda i: True,
    ):
        for image in images:
            if match(image):
                return image
    return None


def try_on_block_reason(product: Product, settings: VirtualWardrobeSettings) -> tuple[str | None, str | None]:
    """Returns (role, reason). ``reason`` explains why AI try-on is not offered for this product."""
    role = role_for(settings, product.product_type.code if product.product_type else None, product.category.slug)
    if role is None:
        return None, "category_not_supported"
    if role not in settings.allowed_categories:
        return role, "category_not_supported"
    if not product.images:
        return role, "garment_image_unavailable"
    if all(i.media.is_demo for i in product.images):
        # Demo illustrations are not photos of real garments: generating on them would be misleading.
        return role, "demo_image"
    return role, None


async def load_variant(session: AsyncSession, variant_id: uuid.UUID | None) -> ProductVariant | None:
    if variant_id is None:
        return None
    return await session.scalar(
        select(ProductVariant)
        .where(ProductVariant.id == variant_id)
        .options(selectinload(ProductVariant.product))
        .execution_options(populate_existing=True)  # fresh images/status, not a stale identity-map copy
    )


async def _quota_used(session: AsyncSession, *conditions) -> int:  # type: ignore[no-untyped-def]
    since = now_utc() - timedelta(hours=24)
    return int(
        await session.scalar(
            select(func.count())
            .select_from(TryOnJob)
            .where(TryOnJob.created_at >= since, TryOnJob.quota_refunded.is_(False), *conditions)
        )
        or 0
    )


async def quota(session: AsyncSession, user_id: uuid.UUID, settings: VirtualWardrobeSettings) -> QuotaOut:
    used = await _quota_used(session, TryOnJob.user_id == user_id)
    return QuotaOut(limit=settings.daily_try_on_limit, used=used, remaining=max(0, settings.daily_try_on_limit - used))


def _fingerprint(asset_id: uuid.UUID, variant_id: uuid.UUID) -> str:
    return hashlib.sha256(f"{asset_id}:{variant_id}".encode()).hexdigest()


async def _by_idempotency_key(session: AsyncSession, user_id: uuid.UUID, key: str) -> TryOnJob | None:
    return await session.scalar(select(TryOnJob).where(TryOnJob.user_id == user_id, TryOnJob.idempotency_key == key))


def _replay(job: TryOnJob, fingerprint: str) -> TryOnJob:
    if job.request_fingerprint != fingerprint:
        raise ConflictError("Ключ идемпотентности уже использован для другого запроса", code="idempotency_key_reused")
    return job


async def create_job(
    session: AsyncSession,
    user_id: uuid.UUID,
    *,
    asset_id: uuid.UUID,
    variant_id: uuid.UUID,
    idempotency_key: str,
    client_ip: str | None,
    settings: VirtualWardrobeSettings,
) -> tuple[TryOnJob, bool]:
    """Returns (job, replayed). A repeated request with the same key returns the same job and is never billed twice."""
    fingerprint = _fingerprint(asset_id, variant_id)
    existing = await _by_idempotency_key(session, user_id, idempotency_key)
    if existing is not None:
        return _replay(existing, fingerprint), True

    available, reason = availability(settings)
    if not available:
        raise IntegrationNotConfigured(
            "AI-примерка временно недоступна", code="try_on_unavailable", details={"reason": reason}
        )
    consent = await _active_consent(session, user_id)
    if consent is None or consent.terms_version != settings.consent_version:
        raise ForbiddenError(
            "Нужно согласие на передачу фото AI-сервису",
            code="consent_required",
            details={"currentVersion": settings.consent_version},
        )
    asset = await session.get(TryOnAsset, asset_id)
    if asset is None or asset.user_id != user_id or asset.kind != TryOnAssetKind.original:
        raise NotFoundError("Фото не найдено", code="photo_not_found")
    if asset.expires_at <= now_utc():
        raise ConflictError("Срок хранения фото истёк, загрузите его снова", code="photo_expired")

    variant = await load_variant(session, variant_id)
    product = variant.product if variant else None
    if (
        variant is None
        or product is None
        or variant.status != VariantStatus.active
        or product.status != ProductStatus.published
    ):
        raise NotFoundError("Товар недоступен", code="variant_not_found")
    role, block = try_on_block_reason(product, settings)
    if block or role is None:
        raise ValidationFailed("Этот товар нельзя примерить", code=block or "category_not_supported")

    limit_error = None
    key = ip_key(client_ip)
    user_used = await _quota_used(session, TryOnJob.user_id == user_id)
    ip_used = await _quota_used(session, TryOnJob.ip_key == key) if key else 0
    if user_used >= settings.daily_try_on_limit or ip_used >= settings.daily_ip_limit:
        limit_error = "daily_limit_reached"
    elif await _quota_used(session) >= settings.global_daily_limit:
        limit_error = "service_limit_reached"
    if limit_error:
        raise RateLimited(
            "Лимит примерок на сегодня исчерпан",
            code=limit_error,
            details={"limit": settings.daily_try_on_limit},
            headers={"Retry-After": "3600"},
        )
    active = await session.scalar(
        select(func.count())
        .select_from(TryOnJob)
        .where(TryOnJob.user_id == user_id, TryOnJob.status.in_([S.pending, S.processing]))
    )
    if (active or 0) >= MAX_ACTIVE_JOBS_PER_USER:
        raise RateLimited("Дождитесь завершения текущих примерок", code="too_many_active_jobs")

    model_name = settings.fashn_model if settings.provider == "fashn" else "mock"
    job = TryOnJob(
        user_id=user_id,
        provider=settings.provider,
        model_name=model_name,
        status=S.pending.value,
        variant_id=variant.id,
        role=role,
        category=provider_category(role, model_name),
        original_asset_id=asset.id,
        ip_key=ip_key(client_ip),
        idempotency_key=idempotency_key,
        request_fingerprint=fingerprint,
        expires_at=asset.expires_at,
    )
    session.add(job)
    try:
        await session.commit()
    except IntegrityError:
        # Two identical requests raced: the loser returns the winner's job.
        await session.rollback()
        winner = await _by_idempotency_key(session, user_id, idempotency_key)
        if winner is None:
            raise
        return _replay(winner, fingerprint), True
    return job, False


async def get_job(session: AsyncSession, user_id: uuid.UUID, job_id: uuid.UUID) -> TryOnJob:
    job = await session.get(TryOnJob, job_id, populate_existing=True)
    # Someone else's job is indistinguishable from a missing one.
    if job is None or job.user_id != user_id:
        raise NotFoundError("Примерка не найдена", code="try_on_not_found")
    return job


async def list_jobs(session: AsyncSession, user_id: uuid.UUID, limit: int = 20) -> list[TryOnJob]:
    return list(
        (
            await session.scalars(
                select(TryOnJob)
                .where(TryOnJob.user_id == user_id, TryOnJob.status != S.deleted)
                .order_by(TryOnJob.created_at.desc())
                .limit(limit)
            )
        ).all()
    )


async def delete_job(session: AsyncSession, user_id: uuid.UUID, job_id: uuid.UUID) -> None:
    job = await get_job(session, user_id, job_id)
    if job.status == S.processing:
        raise ConflictError("Примерка ещё выполняется, удалите её после завершения", code="job_in_progress")
    if job.status == S.deleted:
        return
    await _discard_job_files(session, job, S.deleted)
    await session.commit()


def job_out(job: TryOnJob) -> TryOnOut:
    return TryOnOut(
        id=job.id,
        status=job.status,  # type: ignore[arg-type]
        role=job.role,  # type: ignore[arg-type]
        category=job.category,
        product_variant_id=job.variant_id,
        product_id=job.variant.product_id if job.variant else None,
        original_url=signed_path(job.original_asset_id) if job.original_asset_id else None,
        result_url=signed_path(job.result_asset_id) if job.result_asset_id and job.status == S.completed else None,
        error_code=job.error_code,
        retryable=job.status == S.failed and job.error_code not in ERROR_USER_FAULT | {"consent_revoked"},
        is_demo=get_provider(job.provider).is_demo,
        provider=job.provider,
        created_at=job.created_at,
        finished_at=job.finished_at,
        expires_at=job.expires_at,
    )


# ── Runner ───────────────────────────────────────────────────────────────────


class _JobInputError(Exception):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def backoff() -> Iterator[float]:
    """Polling delays: FASHN v1.6 typically answers in 5–17 s; /v1/status allows 50 requests per 10 s."""
    yield from (1.0, 1.5, 2.0, 2.0, 3.0, 3.0)
    while True:
        yield 5.0


async def _build_input(session: AsyncSession, job: TryOnJob, settings: VirtualWardrobeSettings) -> TryOnInput:
    storage = get_storage()
    original = await session.get(TryOnAsset, job.original_asset_id) if job.original_asset_id else None
    photo = await storage.get_private(original.storage_key) if original else None
    if photo is None:
        raise _JobInputError("photo_not_found")
    variant = await load_variant(session, job.variant_id)
    image = pick_garment_image(variant.product, variant) if variant else None
    if image is None:
        raise _JobInputError("garment_image_unavailable")
    media = image.media
    rendition = (media.renditions or {}).get("medium")
    garment = await storage.get_public(rendition["key"] if rendition else media.storage_key)
    if garment is None:
        raise _JobInputError("garment_image_unavailable")
    with Image.open(io.BytesIO(garment)) as decoded:
        garment_jpeg, _, _ = _encode_jpeg(decoded, max_side=1600, quality=90)
    return TryOnInput(
        model_image=photo,
        garment_image=garment_jpeg,
        role=job.role,
        category=job.category,
        model_name=job.model_name,
        mode=settings.fashn_mode,
        resolution=settings.fashn_max_resolution,
    )


async def _fail(session: AsyncSession, job: TryOnJob, code: str) -> str:
    await session.refresh(job)
    if job.status != S.processing:
        return "skipped"  # consent withdrawn meanwhile: already failed and wiped
    transition(job, S.failed)
    job.error_code = code[:60]
    job.finished_at = now_utc()
    job.quota_refunded = code not in ERROR_USER_FAULT
    await session.commit()
    logger.info("try_on_failed", extra={"job": str(job.id), "error": code})
    return "done"


async def _complete(session: AsyncSession, job: TryOnJob, status: ProviderStatus) -> str:
    try:
        with Image.open(io.BytesIO(status.image or b"")) as decoded:
            decoded.load()
            payload, width, height = _encode_jpeg(decoded, max_side=4096, quality=90)
    except (OSError, SyntaxError, Image.DecompressionBombError):
        return await _fail(session, job, "provider_error")
    await session.refresh(job)
    if job.status != S.processing:
        return "skipped"
    key = f"try-on/{job.user_id}/{now_utc():%Y%m%d}/{uuid.uuid4().hex}_result.jpg"
    await get_storage().put_private(key, payload, "image/jpeg")
    asset = TryOnAsset(
        user_id=job.user_id,
        kind=TryOnAssetKind.result.value,
        storage_key=key,
        content_type="image/jpeg",
        width=width,
        height=height,
        size_bytes=len(payload),
        expires_at=job.expires_at,
    )
    session.add(asset)
    await session.flush()
    job.result_asset_id = asset.id
    transition(job, S.completed)
    job.finished_at = now_utc()
    job.credits_used = status.credits_used
    await session.commit()
    logger.info("try_on_completed", extra={"job": str(job.id), "credits": status.credits_used})
    return "done"


async def _claim(session: AsyncSession, job_id: uuid.UUID, settings: VirtualWardrobeSettings) -> TryOnJob | str:
    await session.execute(select(func.pg_advisory_xact_lock(SLOT_LOCK_KEY)))
    job = await session.scalar(
        select(TryOnJob)
        .where(TryOnJob.id == job_id)
        .with_for_update(of=TryOnJob)
        .execution_options(populate_existing=True)
    )
    if job is None or job.status not in (S.pending, S.processing):
        await session.commit()
        return "skipped"
    if job.status == S.pending:
        active = await session.scalar(select(func.count()).select_from(TryOnJob).where(TryOnJob.status == S.processing))
        if (active or 0) >= settings.max_concurrent_jobs:
            await session.commit()
            return "deferred"
        transition(job, S.processing)
        job.started_at = now_utc()
    job.attempts += 1
    await session.commit()
    return job


async def run_job(
    session: AsyncSession,
    job_id: uuid.UUID,
    *,
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
) -> str:
    """Returns "done" (finished either way), "deferred" (no free slot — run again later) or "skipped"."""
    from app.modules.wardrobe.settings import load_settings

    settings = await load_settings(session)
    claimed = await _claim(session, job_id, settings)
    if isinstance(claimed, str):
        return claimed
    job = claimed
    provider = get_provider(job.provider)
    deadline = (job.started_at or now_utc()) + timedelta(seconds=get_settings().try_on_job_timeout_seconds)
    delays = backoff()
    try:
        while not job.provider_job_id:
            try:
                request = await _build_input(session, job, settings)
                job.provider_job_id = await provider.submit(request)
                await session.commit()
            except ProviderError as exc:
                if not exc.retryable or now_utc() + timedelta(seconds=5) > deadline:
                    raise
                await sleep(next(delays) * 2)
        while True:
            if now_utc() > deadline:
                return await _fail(session, job, "timeout")
            await sleep(next(delays))
            try:
                status = await provider.status(job.provider_job_id)
            except ProviderError as exc:
                if exc.retryable:
                    continue
                raise
            if status.state == "running":
                continue
            if status.state == "failed":
                return await _fail(session, job, status.error_code or "provider_error")
            return await _complete(session, job, status)
    except ProviderError as exc:
        return await _fail(session, job, exc.code)
    except _JobInputError as exc:
        return await _fail(session, job, exc.code)


# ── Dispatch ─────────────────────────────────────────────────────────────────

_inline_tasks: set[asyncio.Task] = set()


def dispatch(job_id: uuid.UUID) -> None:
    if get_settings().try_on_executor == "celery":
        from app.workers.celery_app import celery_app

        celery_app.send_task("skos.run_try_on", args=[str(job_id)])
        return
    task = asyncio.get_running_loop().create_task(_run_inline(job_id))
    _inline_tasks.add(task)
    task.add_done_callback(_inline_tasks.discard)


async def _run_inline(job_id: uuid.UUID) -> None:
    from app.db.session import get_sessionmaker

    started = time.monotonic()
    try:
        while True:
            async with get_sessionmaker()() as session:
                outcome = await run_job(session, job_id)
            if outcome != "deferred" or time.monotonic() - started > get_settings().try_on_job_timeout_seconds:
                return
            await asyncio.sleep(2)
    except Exception:
        logger.exception("try_on_inline_runner_failed", extra={"job": str(job_id)})


async def drain_inline() -> None:
    """Tests: wait until in-process jobs finish."""
    while _inline_tasks:
        await asyncio.gather(*list(_inline_tasks), return_exceptions=True)


# ── Retention ────────────────────────────────────────────────────────────────


async def expire_data(session: AsyncSession, now: datetime | None = None) -> dict[str, int]:
    """Deletes expired photos/results and fails jobs stuck far beyond the deadline (crashed worker)."""
    now = now or now_utc()
    stuck_before = now - timedelta(seconds=get_settings().try_on_job_timeout_seconds * 3)
    stuck = (
        await session.scalars(
            select(TryOnJob).where(
                TryOnJob.status.in_([S.pending, S.processing]),
                TryOnJob.created_at < stuck_before,
            )
        )
    ).all()
    for job in stuck:
        job.status = S.failed.value
        job.error_code = "timeout"
        job.quota_refunded = True
        job.finished_at = now
    jobs = (
        await session.scalars(
            select(TryOnJob).where(TryOnJob.expires_at <= now, TryOnJob.status.in_([S.completed, S.failed]))
        )
    ).all()
    for job in jobs:
        await _discard_job_files(session, job, S.expired)
        job.original_asset_id = None
    await session.flush()
    assets = (await session.scalars(select(TryOnAsset).where(TryOnAsset.expires_at <= now))).all()
    for asset in assets:
        await _delete_asset_row(session, asset)
    await session.commit()
    return {"try_on_jobs_expired": len(jobs), "try_on_files_deleted": len(assets), "try_on_jobs_stuck": len(stuck)}
