"""Virtual wardrobe API.

* ``/public/virtual-wardrobe``   — catalog for the fitting room, public rules, signed private files;
* ``/customer/virtual-wardrobe`` — photos, consent, try-on jobs and saved looks of the signed-in customer;
* ``/admin/virtual-wardrobe``    — limits/provider switch and aggregate usage statistics (no access to photos).
"""

from __future__ import annotations

import re
import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, File, Header, Query, Request, Response, UploadFile, status
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.context import StoreContext, store_context
from app.core.errors import ValidationFailed
from app.core.rate_limit import RateLimit, end_user_ip, enforce
from app.core.schemas import OkResponse
from app.db.session import get_session
from app.modules.admin.audit import Actor, diff, record
from app.modules.auth.deps import AuthContext, current_customer, require
from app.modules.auth.permissions import P
from app.modules.content.models import StoreSetting
from app.modules.wardrobe import catalog, looks, service, stats
from app.modules.wardrobe.schemas import (
    AdminStatsOut,
    AssetOut,
    ConsentIn,
    ConsentOut,
    LookCreate,
    LookImport,
    LookOut,
    LookUpdate,
    PublicSettingsOut,
    TryOnAvailabilityOut,
    TryOnCreate,
    TryOnListOut,
    TryOnOut,
    WardrobeCatalogOut,
)
from app.modules.wardrobe.settings import SETTINGS_KEY, VirtualWardrobeSettings, load_settings

public_router = APIRouter(prefix="/virtual-wardrobe", tags=["public: virtual wardrobe"])
customer_router = APIRouter(prefix="/virtual-wardrobe", tags=["customer: virtual wardrobe"])
admin_router = APIRouter(prefix="/virtual-wardrobe", tags=["admin: virtual wardrobe"])

IDEMPOTENCY_RE = re.compile(r"^[A-Za-z0-9_\-:.]{8,100}$")


# ── Public ───────────────────────────────────────────────────────────────────


def public_settings(settings: VirtualWardrobeSettings) -> PublicSettingsOut:
    available, reason = service.availability(settings)
    from app.modules.wardrobe.providers import get_provider

    return PublicSettingsOut(
        try_on=TryOnAvailabilityOut(
            enabled=settings.enabled,
            available=available,
            reason=reason,
            provider=settings.provider,
            is_demo=get_provider(settings.provider).is_demo,
        ),
        daily_try_on_limit=settings.daily_try_on_limit,
        max_upload_bytes=settings.max_upload_bytes,
        accepted_types=service.ACCEPTED_TYPES,
        retention_days=settings.retention_days,
        allowed_categories=settings.allowed_categories,
        consent_version=settings.consent_version,
        product_type_roles=settings.product_type_roles,
        category_roles=settings.category_roles,
        features={"arMirror": settings.ar_mirror_enabled, "avatar3d": settings.avatar3d_enabled},
    )


@public_router.get("/settings", response_model=PublicSettingsOut, summary="Правила и доступность AI-примерки")
async def get_public_settings(response: Response, session: AsyncSession = Depends(get_session)):
    response.headers["Cache-Control"] = "public, max-age=30"
    return public_settings(await load_settings(session))


@public_router.get("/catalog", response_model=WardrobeCatalogOut, summary="Реальные товары для примерочной")
async def get_catalog(
    response: Response,
    role: Annotated[str | None, Query(description="tops,bottoms,outerwear,sets через запятую")] = None,
    ids: Annotated[str | None, Query(description="ID товаров через запятую (восстановление образа)")] = None,
    page: Annotated[int, Query(ge=1, le=1000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=96)] = 24,
    ctx: StoreContext = Depends(store_context),
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("wardrobe_catalog", 300, 60)),
):
    roles = [
        r for r in (role or "tops,bottoms,outerwear,sets").split(",") if r in ("tops", "bottoms", "outerwear", "sets")
    ]
    product_ids = []
    for raw in (ids or "").split(",")[:48]:
        try:
            product_ids.append(uuid.UUID(raw.strip()))
        except ValueError:
            continue
    if ids is not None and not product_ids:
        return WardrobeCatalogOut(items=[], page=page, page_size=page_size, total=0)
    response.headers["Cache-Control"] = "public, max-age=60, stale-while-revalidate=120"
    return await catalog.list_items(
        session, ctx, await load_settings(session), roles=roles, ids=product_ids, page=page, page_size=page_size
    )


@public_router.get(
    "/files/{asset_id}",
    response_class=Response,
    summary="Приватный файл по временной подписанной ссылке (выдаётся только владельцу)",
    responses={200: {"content": {"image/jpeg": {}}}, 403: {"description": "Ссылка устарела"}},
)
async def get_file(
    asset_id: uuid.UUID,
    exp: Annotated[int, Query()],
    sig: Annotated[str, Query(max_length=64)],
    session: AsyncSession = Depends(get_session),
):
    data = await service.read_signed_file(session, asset_id, exp, sig)
    return Response(
        content=data,
        media_type="image/jpeg",
        headers={"Cache-Control": "private, no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer"},
    )


# ── Customer: photos & consent ───────────────────────────────────────────────


@customer_router.post("/assets", response_model=AssetOut, status_code=status.HTTP_201_CREATED)
async def upload_photo(
    file: UploadFile = File(...),
    auth: AuthContext = Depends(current_customer),
    session: AsyncSession = Depends(get_session),
):
    await enforce(f"try_on_upload:{auth.user.id}", 20, 3600)
    settings = await load_settings(session)
    data = await file.read(settings.max_upload_bytes + 1)
    asset = await service.store_original(session, auth.user.id, data, file.content_type, settings)
    return service.asset_out(asset)


@customer_router.delete("/assets/{asset_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_photo(
    asset_id: uuid.UUID, auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)
):
    await service.delete_original(session, auth.user.id, asset_id)


@customer_router.get("/consent", response_model=ConsentOut)
async def get_consent(auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)):
    return await service.consent_state(session, auth.user.id, await load_settings(session))


@customer_router.post("/consent", response_model=ConsentOut)
async def give_consent(
    body: ConsentIn,
    request: Request,
    auth: AuthContext = Depends(current_customer),
    session: AsyncSession = Depends(get_session),
):
    return await service.grant_consent(
        session, auth.user.id, body.terms_version, await load_settings(session), request.headers.get("user-agent")
    )


@customer_router.delete("/consent", response_model=OkResponse, summary="Отозвать согласие и удалить все фото")
async def withdraw_consent(auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)):
    await service.revoke_consent(session, auth.user.id)
    return OkResponse()


# ── Customer: try-on jobs ────────────────────────────────────────────────────


@customer_router.post(
    "/try-ons",
    response_model=TryOnOut,
    status_code=status.HTTP_202_ACCEPTED,
    responses={
        403: {"description": "consent_required"},
        409: {"description": "idempotency_key_reused / photo_expired"},
        429: {"description": "daily_limit_reached / service_limit_reached / too_many_active_jobs"},
        503: {"description": "try_on_unavailable"},
    },
)
async def start_try_on(
    body: TryOnCreate,
    request: Request,
    response: Response,
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key", max_length=100)] = None,
    auth: AuthContext = Depends(current_customer),
    session: AsyncSession = Depends(get_session),
):
    if not idempotency_key or not IDEMPOTENCY_RE.match(idempotency_key):
        raise ValidationFailed("Нужен заголовок Idempotency-Key", code="idempotency_key_required")
    await enforce(f"try_on_start:{auth.user.id}", 10, 60)
    job, replayed = await service.create_job(
        session,
        auth.user.id,
        asset_id=body.asset_id,
        variant_id=body.product_variant_id,
        idempotency_key=idempotency_key,
        client_ip=end_user_ip(request),
        settings=await load_settings(session),
    )
    if replayed:
        response.headers["Idempotent-Replayed"] = "true"
    else:
        service.dispatch(job.id)
    return service.job_out(await service.get_job(session, auth.user.id, job.id))


@customer_router.get("/try-ons", response_model=TryOnListOut)
async def list_try_ons(auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)):
    jobs = await service.list_jobs(session, auth.user.id)
    quota = await service.quota(session, auth.user.id, await load_settings(session))
    return TryOnListOut(items=[service.job_out(j) for j in jobs], quota=quota)


@customer_router.get("/try-ons/{job_id}", response_model=TryOnOut)
async def get_try_on(
    job_id: uuid.UUID,
    response: Response,
    auth: AuthContext = Depends(current_customer),
    session: AsyncSession = Depends(get_session),
):
    response.headers["Cache-Control"] = "no-store"
    return service.job_out(await service.get_job(session, auth.user.id, job_id))


@customer_router.delete("/try-ons/{job_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_try_on(
    job_id: uuid.UUID, auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)
):
    await service.delete_job(session, auth.user.id, job_id)


# ── Customer: looks ──────────────────────────────────────────────────────────


@customer_router.get("/looks", response_model=list[LookOut])
async def list_looks(auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)):
    return await looks.list_looks(session, auth.user.id)


@customer_router.post("/looks", response_model=LookOut, status_code=status.HTTP_201_CREATED)
async def create_look(
    body: LookCreate,
    response: Response,
    auth: AuthContext = Depends(current_customer),
    session: AsyncSession = Depends(get_session),
):
    look, created = await looks.create_look(session, auth.user.id, body)
    if not created:
        response.status_code = status.HTTP_200_OK
    return await looks.look_out(session, look)


@customer_router.post("/looks/import", response_model=list[LookOut], summary="Перенос образов гостя после входа")
async def import_looks(
    body: LookImport, auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)
):
    imported = await looks.import_looks(session, auth.user.id, body.looks)
    return [await looks.look_out(session, look) for look in imported]


@customer_router.patch("/looks/{look_id}", response_model=LookOut)
async def update_look(
    look_id: uuid.UUID,
    body: LookUpdate,
    auth: AuthContext = Depends(current_customer),
    session: AsyncSession = Depends(get_session),
):
    return await looks.look_out(session, await looks.update_look(session, auth.user.id, look_id, body))


@customer_router.delete("/looks/{look_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_look(
    look_id: uuid.UUID, auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)
):
    await looks.delete_look(session, auth.user.id, look_id)


# ── Admin ────────────────────────────────────────────────────────────────────


class AdminSettingsOut(VirtualWardrobeSettings):
    provider_configured: bool = False
    storage_configured: bool = False


async def _admin_settings(session: AsyncSession) -> AdminSettingsOut:
    from app.integrations.storage import get_storage
    from app.modules.wardrobe.providers import FashnProvider

    settings = await load_settings(session)
    return AdminSettingsOut(
        **settings.model_dump(),
        provider_configured=FashnProvider().unavailable_reason() is None,
        storage_configured=get_storage().private_configured(),
    )


@admin_router.get("/settings", response_model=AdminSettingsOut)
async def admin_get_settings(
    session: AsyncSession = Depends(get_session), _: Actor = Depends(require(P.settings_read))
):
    return await _admin_settings(session)


@admin_router.put("/settings", response_model=AdminSettingsOut, summary="Лимиты, провайдер, хранение")
async def admin_put_settings(
    value: dict,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.settings_write)),
):
    value = {k: v for k, v in value.items() if k not in ("providerConfigured", "storageConfigured")}
    try:
        validated = VirtualWardrobeSettings.model_validate(value).model_dump(mode="json", by_alias=True)
    except ValidationError as exc:
        raise ValidationFailed(
            "Некорректные настройки примерочной",
            field_errors={".".join(map(str, e["loc"])): [e["type"]] for e in exc.errors()},
        ) from exc
    setting = await session.get(StoreSetting, SETTINGS_KEY)
    before = dict(setting.value) if setting else {}
    if setting is None:
        setting = StoreSetting(key=SETTINGS_KEY, value=validated, is_public=False)
        session.add(setting)
    setting.value, setting.updated_by = validated, actor.user_id
    await session.flush()
    await record(
        session,
        actor,
        "settings.update",
        entity_type="store_setting",
        entity_id=SETTINGS_KEY,
        changes=diff(before, validated),
    )
    await session.commit()
    return await _admin_settings(session)


@admin_router.get("/stats", response_model=AdminStatsOut, summary="Использование и конверсия (агрегаты)")
async def admin_stats(
    days: Annotated[int, Query(ge=1, le=90)] = 30,
    session: AsyncSession = Depends(get_session),
    _: Actor = Depends(require(P.analytics_read)),
):
    return await stats.usage(session, await load_settings(session), days)
