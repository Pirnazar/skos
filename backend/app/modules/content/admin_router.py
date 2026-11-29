"""Admin: site content (banners, home blocks, pages, FAQ), store settings, delivery & payment configuration,
media library."""

import uuid
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile, status
from pydantic import Field, ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import NotFoundError, ValidationFailed
from app.core.schemas import CamelModel, Page
from app.core.text import SLUG_RE
from app.db.session import get_session
from app.db.utils import paginate
from app.modules.admin.audit import Actor, diff, record
from app.modules.admin.crud import crud_router
from app.modules.auth.deps import require
from app.modules.auth.permissions import P
from app.modules.content.models import Banner, ContentPage, FaqItem, HomeBlock, StoreSetting
from app.modules.content.settings_schemas import SETTINGS_SCHEMAS
from app.modules.media import service as media_service
from app.modules.media.models import MediaFile
from app.modules.payments.models import PaymentMethod
from app.modules.shipping.models import ShippingMethod

router = APIRouter()
Translations = dict[str, dict]


# ── Schemas ──────────────────────────────────────────────────────────────────


class BannerIn(CamelModel):
    placement: str = Field(max_length=40, pattern=r"^[a-z0-9_]+$")
    title: str = Field(max_length=200)
    subtitle: str = Field("", max_length=400)
    cta_label: str | None = Field(None, max_length=60)
    link_url: str | None = Field(None, max_length=500)
    image_id: uuid.UUID | None = None
    mobile_image_id: uuid.UUID | None = None
    translations: Translations = {}
    sort_order: int = 0
    is_published: bool = False
    starts_at: datetime | None = None
    ends_at: datetime | None = None


class BannerUpdate(CamelModel):
    placement: str | None = Field(None, max_length=40, pattern=r"^[a-z0-9_]+$")
    title: str | None = Field(None, max_length=200)
    subtitle: str | None = Field(None, max_length=400)
    cta_label: str | None = Field(None, max_length=60)
    link_url: str | None = Field(None, max_length=500)
    image_id: uuid.UUID | None = None
    mobile_image_id: uuid.UUID | None = None
    translations: Translations | None = None
    sort_order: int | None = None
    is_published: bool | None = None
    starts_at: datetime | None = None
    ends_at: datetime | None = None


class BannerAdminOut(BannerIn):
    id: uuid.UUID
    created_at: datetime
    updated_at: datetime


HomeBlockType = Literal["hero", "categories", "product_carousel", "featured_collection", "promo", "about", "text"]


class HomeBlockIn(CamelModel):
    type: HomeBlockType
    title: str = Field("", max_length=200)
    subtitle: str = Field("", max_length=500)
    translations: Translations = {}
    image_id: uuid.UUID | None = None
    settings: dict = Field(
        {},
        description=(
            'product_carousel: {"source": "new|popular|bestseller|featured|collection|category", '
            '"collection": "slug", "limit": 8}'
        ),
    )
    sort_order: int = 0
    is_published: bool = True


class HomeBlockUpdate(CamelModel):
    type: HomeBlockType | None = None
    title: str | None = Field(None, max_length=200)
    subtitle: str | None = Field(None, max_length=500)
    translations: Translations | None = None
    image_id: uuid.UUID | None = None
    settings: dict | None = None
    sort_order: int | None = None
    is_published: bool | None = None


class HomeBlockAdminOut(HomeBlockIn):
    id: uuid.UUID


class PageSectionIn(CamelModel):
    heading: str | None = Field(None, max_length=200)
    paragraphs: list[str] = Field(max_length=100)


class PageIn(CamelModel):
    slug: str = Field(max_length=120, pattern=SLUG_RE)
    title: str = Field(max_length=200)
    intro: str | None = Field(None, max_length=2000)
    sections: list[PageSectionIn] = []
    translations: Translations = {}
    status: Literal["draft", "placeholder", "published"] = "draft"
    show_seller_details: bool = False
    seo_title: str | None = Field(None, max_length=200)
    seo_description: str | None = Field(None, max_length=400)
    sort_order: int = 0


class PageUpdate(CamelModel):
    slug: str | None = Field(None, max_length=120, pattern=SLUG_RE)
    title: str | None = Field(None, max_length=200)
    intro: str | None = Field(None, max_length=2000)
    sections: list[PageSectionIn] | None = None
    translations: Translations | None = None
    status: Literal["draft", "placeholder", "published"] | None = None
    show_seller_details: bool | None = None
    seo_title: str | None = Field(None, max_length=200)
    seo_description: str | None = Field(None, max_length=400)
    sort_order: int | None = None


class PageAdminOut(PageIn):
    id: uuid.UUID
    updated_at: datetime


class FaqIn(CamelModel):
    group: str = Field("general", max_length=60)
    question: str = Field(max_length=300)
    answer: str = Field(max_length=5000)
    translations: Translations = {}
    sort_order: int = 0
    is_published: bool = True


class FaqUpdate(CamelModel):
    group: str | None = Field(None, max_length=60)
    question: str | None = Field(None, max_length=300)
    answer: str | None = Field(None, max_length=5000)
    translations: Translations | None = None
    sort_order: int | None = None
    is_published: bool | None = None


class FaqAdminOut(FaqIn):
    id: uuid.UUID


class ShippingMethodIn(CamelModel):
    code: str = Field(max_length=40, pattern=r"^[a-z0-9_]+$")
    market: Literal["RU", "TM"]
    provider: Literal["manual", "pickup", "cdek", "russian_post", "boxberry"]
    title: str = Field(max_length=200)
    description: str = Field("", max_length=500)
    translations: Translations = {}
    requires_address: bool = True
    requires_pickup_point: bool = False
    price_amount: int | None = Field(None, ge=0, description="null — стоимость рассчитывает магазин")
    free_from_amount: int | None = Field(None, ge=0)
    region_prices: dict[str, int] = {}
    allowed_regions: list[str] | None = None
    eta_text: str | None = Field(None, max_length=120)
    is_enabled: bool = True
    unavailable_reason: str | None = Field(None, max_length=300)
    sort_order: int = 0
    settings: dict = Field({}, description='{"pickupPoints": [{"id","name","address","city","hours"}]}')


class ShippingMethodUpdate(CamelModel):
    provider: Literal["manual", "pickup", "cdek", "russian_post", "boxberry"] | None = None
    title: str | None = Field(None, max_length=200)
    description: str | None = Field(None, max_length=500)
    translations: Translations | None = None
    requires_address: bool | None = None
    requires_pickup_point: bool | None = None
    price_amount: int | None = Field(None, ge=0)
    free_from_amount: int | None = Field(None, ge=0)
    region_prices: dict[str, int] | None = None
    allowed_regions: list[str] | None = None
    eta_text: str | None = Field(None, max_length=120)
    is_enabled: bool | None = None
    unavailable_reason: str | None = Field(None, max_length=300)
    sort_order: int | None = None
    settings: dict | None = None


class ShippingMethodAdminOut(ShippingMethodIn):
    id: uuid.UUID


class PaymentMethodIn(CamelModel):
    code: str = Field(max_length=40, pattern=r"^[a-z0-9_]+$")
    market: Literal["RU", "TM"]
    kind: Literal["online", "cash_on_delivery", "card_on_delivery"]
    provider: Literal["offline", "yookassa", "tbank", "mock"]
    title: str = Field(max_length=200)
    description: str = Field("", max_length=500)
    translations: Translations = {}
    is_enabled: bool = True
    unavailable_reason: str | None = Field(None, max_length=300)
    sort_order: int = 0
    shipping_method_codes: list[str] | None = None


class PaymentMethodUpdate(CamelModel):
    provider: Literal["offline", "yookassa", "tbank", "mock"] | None = None
    title: str | None = Field(None, max_length=200)
    description: str | None = Field(None, max_length=500)
    translations: Translations | None = None
    is_enabled: bool | None = None
    unavailable_reason: str | None = Field(None, max_length=300)
    sort_order: int | None = None
    shipping_method_codes: list[str] | None = None


class PaymentMethodAdminOut(PaymentMethodIn):
    id: uuid.UUID


async def _validate_payment_method(session: AsyncSession, obj, data: dict) -> None:  # type: ignore[no-untyped-def]
    kind = data.get("kind") or (obj.kind if obj else None)
    provider = data.get("provider") or (obj.provider if obj else None)
    if (kind == "online") == (provider == "offline"):
        raise ValidationFailed(
            "Онлайн-оплата требует онлайн-провайдера, оплата при получении — offline",
            field_errors={"provider": ["mismatch"]},
        )


for path, model, entity, cs, us, os_, perm_r, perm_w, order, validator in (
    (
        "/banners",
        Banner,
        "banner",
        BannerIn,
        BannerUpdate,
        BannerAdminOut,
        P.content_read,
        P.content_write,
        [Banner.placement, Banner.sort_order],
        None,
    ),
    (
        "/home-blocks",
        HomeBlock,
        "home_block",
        HomeBlockIn,
        HomeBlockUpdate,
        HomeBlockAdminOut,
        P.content_read,
        P.content_write,
        [HomeBlock.sort_order],
        None,
    ),
    (
        "/pages",
        ContentPage,
        "content_page",
        PageIn,
        PageUpdate,
        PageAdminOut,
        P.content_read,
        P.content_write,
        [ContentPage.sort_order, ContentPage.slug],
        None,
    ),
    (
        "/faq",
        FaqItem,
        "faq_item",
        FaqIn,
        FaqUpdate,
        FaqAdminOut,
        P.content_read,
        P.content_write,
        [FaqItem.group, FaqItem.sort_order],
        None,
    ),
    (
        "/shipping-methods",
        ShippingMethod,
        "shipping_method",
        ShippingMethodIn,
        ShippingMethodUpdate,
        ShippingMethodAdminOut,
        P.settings_read,
        P.shipping_manage,
        [ShippingMethod.market, ShippingMethod.sort_order],
        None,
    ),
    (
        "/payment-methods",
        PaymentMethod,
        "payment_method",
        PaymentMethodIn,
        PaymentMethodUpdate,
        PaymentMethodAdminOut,
        P.settings_read,
        P.payment_settings_manage,
        [PaymentMethod.market, PaymentMethod.sort_order],
        _validate_payment_method,
    ),
):
    tag = "admin: content" if perm_w == P.content_write else "admin: store settings"
    router.include_router(
        crud_router(
            prefix=path,
            tag=tag,
            model=model,
            entity=entity,
            create_schema=cs,
            update_schema=us,
            out_schema=os_,
            read_perm=perm_r,
            write_perm=perm_w,
            order_by=order,
            validate=validator,
        )
    )


# ── Store settings ───────────────────────────────────────────────────────────

class HomeBlockOrder(CamelModel):
    ids: list[uuid.UUID] = Field(min_length=1, max_length=500)


@router.put("/home-blocks/order", status_code=status.HTTP_204_NO_CONTENT, tags=["admin: content"])
async def reorder_home_blocks(
    body: HomeBlockOrder,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.content_write)),
):
    blocks = (await session.scalars(select(HomeBlock).order_by(HomeBlock.id).with_for_update(of=HomeBlock))).all()
    if len(set(body.ids)) != len(body.ids) or set(body.ids) != {block.id for block in blocks}:
        raise ValidationFailed("Список блоков изменился. Обновите страницу и повторите перестановку.")
    by_id = {block.id: block for block in blocks}
    before = {str(block.id): block.sort_order for block in blocks}
    for position, block_id in enumerate(body.ids):
        by_id[block_id].sort_order = position
    await record(session, actor, "home_blocks.reorder", entity_type="home_block", changes={
        "before": before, "after": {str(block_id): index for index, block_id in enumerate(body.ids)},
    })
    await session.commit()


class SettingOut(CamelModel):
    key: str
    value: dict
    is_public: bool
    updated_at: datetime


@router.get("/settings", response_model=list[SettingOut], tags=["admin: store settings"])
async def list_settings(session: AsyncSession = Depends(get_session), _: Actor = Depends(require(P.settings_read))):
    return [
        SettingOut.model_validate(s)
        for s in (await session.scalars(select(StoreSetting).order_by(StoreSetting.key))).all()
    ]


@router.put(
    "/settings/{key}",
    response_model=SettingOut,
    tags=["admin: store settings"],
    summary="Изменить настройку (brand, contacts, socials, seo, checkout, returns_policy, data_retention, "
    "launch_checklist)",
)
async def put_setting(
    key: str,
    value: dict,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.settings_write)),
):
    if key not in SETTINGS_SCHEMAS:
        raise NotFoundError("Неизвестная настройка")
    schema, is_public = SETTINGS_SCHEMAS[key]
    if key in ("data_retention", "launch_checklist") and not actor.can(P.compliance_manage):
        from app.core.errors import ForbiddenError

        raise ForbiddenError(
            "Эту настройку меняет только compliance.manage", details={"missing": [P.compliance_manage]}
        )
    try:
        validated = schema.model_validate(value).model_dump(mode="json", by_alias=True)
    except ValidationError as exc:
        raise ValidationFailed(
            "Некорректное значение настройки",
            field_errors={".".join(map(str, e["loc"])): [e["type"]] for e in exc.errors()},
        ) from exc
    setting = await session.get(StoreSetting, key)
    before = dict(setting.value) if setting else {}
    if setting is None:
        setting = StoreSetting(key=key, value=validated, is_public=is_public)
        session.add(setting)
    setting.value, setting.updated_by, setting.is_public = validated, actor.user_id, is_public
    await session.flush()
    await record(
        session, actor, "settings.update", entity_type="store_setting", entity_id=key, changes=diff(before, validated)
    )
    await session.commit()
    await session.refresh(setting)
    return SettingOut.model_validate(setting)


# ── Media library ────────────────────────────────────────────────────────────


class MediaAdminOut(CamelModel):
    id: uuid.UUID
    url: str
    thumb_url: str
    width: int
    height: int
    size_bytes: int
    alt: str
    original_filename: str
    is_demo: bool
    created_at: datetime


def _media_out(m: MediaFile) -> MediaAdminOut:
    return MediaAdminOut(
        id=m.id,
        url=m.url,
        thumb_url=m.rendition_url("thumb"),
        width=m.width,
        height=m.height,
        size_bytes=m.size_bytes,
        alt=m.alt,
        original_filename=m.original_filename,
        is_demo=m.is_demo,
        created_at=m.created_at,
    )


@router.post(
    "/media",
    response_model=MediaAdminOut,
    status_code=status.HTTP_201_CREATED,
    tags=["admin: media"],
    summary="Загрузить изображение (баннеры, коллекции, категории)",
)
async def upload_media(
    file: UploadFile = File(...),
    alt: str = Form("", max_length=250),
    folder: Literal["products", "banners", "collections", "categories", "content"] = Form("content"),
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.media_write)),
):
    media = await media_service.store_image(
        session,
        await file.read(),
        file.content_type,
        filename=file.filename or "",
        alt=alt,
        folder=folder,
        uploaded_by=actor.user_id,
    )
    await record(session, actor, "media.upload", entity_type="media", entity_id=media.id, changes={"folder": folder})
    await session.commit()
    return _media_out(media)


@router.get("/media", response_model=Page[MediaAdminOut], tags=["admin: media"])
async def list_media(
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    session: AsyncSession = Depends(get_session),
    _: Actor = Depends(require(P.content_read)),
):
    items, total = await paginate(session, select(MediaFile).order_by(MediaFile.created_at.desc()), page, page_size)
    return Page(items=[_media_out(m) for m in items], page=page, page_size=page_size, total=total)


@router.delete("/media/{media_id}", status_code=status.HTTP_204_NO_CONTENT, tags=["admin: media"])
async def delete_media(
    media_id: uuid.UUID, session: AsyncSession = Depends(get_session), actor: Actor = Depends(require(P.media_write))
):
    from sqlalchemy.exc import IntegrityError

    from app.core.errors import ConflictError

    media = await session.get(MediaFile, media_id)
    if media is None:
        raise NotFoundError("Файл не найден")
    await session.delete(media)
    try:
        await session.flush()
    except IntegrityError as exc:
        raise ConflictError("Файл используется товаром", code="media_in_use") from exc
    await record(session, actor, "media.delete", entity_type="media", entity_id=media_id)
    await session.commit()
    await media_service.delete_media_objects(media)
