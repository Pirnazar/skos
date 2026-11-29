"""Customer account: profile, addresses, favorites, consents, personal-data requests."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.context import StoreContext, store_context
from app.core.errors import NotFoundError, ValidationFailed
from app.core.markets import MARKETS, normalize_any_phone
from app.core.rate_limit import RateLimit, end_user_ip
from app.core.schemas import OkResponse
from app.db.session import get_session
from app.modules.auth.deps import AuthContext, current_customer
from app.modules.catalog import service as catalog
from app.modules.catalog.models import Product, ProductStatus
from app.modules.compliance import consents
from app.modules.compliance import service as compliance
from app.modules.compliance.models import ConsentType, CustomerConsent, DataSubjectRequest
from app.modules.users.models import Address, CustomerProfile, Favorite
from app.modules.users.schemas import (
    AddressIn,
    AddressOut,
    ConsentStatus,
    DataRequestIn,
    DataRequestOut,
    FavoritesMerge,
    FavoritesOut,
    MarketingConsentUpdate,
    MeOut,
    MeUpdate,
)

router = APIRouter(tags=["customer: account"])


async def me_out(session: AsyncSession, auth: AuthContext) -> MeOut:
    user = auth.user
    profile = await session.get(CustomerProfile, user.id)
    return MeOut(
        id=str(user.id),
        first_name=user.first_name,
        last_name=user.last_name,
        email=user.email,
        phone=user.phone or "",
        marketing_consent=await consents.has_active_consent(session, user.id, ConsentType.marketing_email),
        email_verified=user.email_verified_at is not None,
        locale=profile.preferred_locale if profile else "ru",
        market=profile.preferred_market if profile else "RU",
        birth_date=profile.birth_date if profile else None,
        created_at=user.created_at,
    )


@router.get("/me", response_model=MeOut)
async def get_me(auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)):
    return await me_out(session, auth)


@router.patch("/me", response_model=MeOut)
async def update_me(
    body: MeUpdate, auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)
):
    user = auth.user
    if body.first_name is not None:
        user.first_name = body.first_name.strip()
    if body.last_name is not None:
        user.last_name = body.last_name.strip()
    if body.phone is not None:
        if body.phone.strip():
            phone = normalize_any_phone(body.phone)
            if phone is None:
                raise ValidationFailed("Некорректный телефон", field_errors={"phone": ["phone"]})
            if phone != user.phone:
                user.phone, user.phone_verified_at = phone, None
        else:
            user.phone = None
    profile = await session.get(CustomerProfile, user.id)
    if profile is None:
        profile = CustomerProfile(user_id=user.id)
        session.add(profile)
    if body.locale:
        profile.preferred_locale = body.locale
    if body.market:
        profile.preferred_market = body.market
    if body.birth_date is not None:
        profile.birth_date = body.birth_date
    await session.commit()
    return await me_out(session, auth)


# ── Addresses ────────────────────────────────────────────────────────────────


def _address_out(a: Address) -> AddressOut:
    return AddressOut(
        id=str(a.id),
        label=a.label,
        recipient_name=a.recipient_name,
        phone=a.phone,
        country=a.country,
        region=a.region,
        city=a.city,
        address_line=a.address_line,
        postal_code=a.postal_code,
        is_default=a.is_default,
    )


def _validate_address(body: AddressIn) -> None:
    if body.region not in MARKETS[body.country].regions:
        raise ValidationFailed("Неизвестный регион", field_errors={"region": ["region"]})


async def _owned_address(session: AsyncSession, address_id: uuid.UUID, user_id: uuid.UUID) -> Address:
    address = await session.scalar(select(Address).where(Address.id == address_id, Address.user_id == user_id))
    if address is None:
        raise NotFoundError("Адрес не найден")
    return address


async def _clear_default(session: AsyncSession, user_id: uuid.UUID) -> None:
    await session.execute(update(Address).where(Address.user_id == user_id).values(is_default=False))


@router.get("/addresses", response_model=list[AddressOut])
async def list_addresses(auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)):
    rows = await session.scalars(
        select(Address).where(Address.user_id == auth.user.id).order_by(Address.is_default.desc(), Address.created_at)
    )
    return [_address_out(a) for a in rows.all()]


@router.post("/addresses", response_model=AddressOut, status_code=status.HTTP_201_CREATED)
async def create_address(
    body: AddressIn, auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)
):
    _validate_address(body)
    count = len((await session.scalars(select(Address.id).where(Address.user_id == auth.user.id))).all())
    if count >= 20:
        raise ValidationFailed("Слишком много адресов", code="too_many_addresses")
    if body.is_default or count == 0:
        await _clear_default(session, auth.user.id)
    address = Address(
        user_id=auth.user.id, **body.model_dump(exclude={"is_default"}), is_default=body.is_default or count == 0
    )
    session.add(address)
    await session.commit()
    return _address_out(address)


@router.put("/addresses/{address_id}", response_model=AddressOut)
async def replace_address(
    address_id: uuid.UUID,
    body: AddressIn,
    auth: AuthContext = Depends(current_customer),
    session: AsyncSession = Depends(get_session),
):
    _validate_address(body)
    address = await _owned_address(session, address_id, auth.user.id)
    if body.is_default and not address.is_default:
        await _clear_default(session, auth.user.id)
    for key, value in body.model_dump().items():
        setattr(address, key, value)
    await session.commit()
    return _address_out(address)


@router.delete("/addresses/{address_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_address(
    address_id: uuid.UUID, auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)
):
    address = await _owned_address(session, address_id, auth.user.id)
    await session.delete(address)
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ── Favorites ────────────────────────────────────────────────────────────────


async def _favorites_out(session: AsyncSession, user_id: uuid.UUID, ctx: StoreContext) -> FavoritesOut:
    ids = list(
        (
            await session.scalars(
                select(Favorite.product_id)
                .join(Product, Product.id == Favorite.product_id)
                .where(Favorite.user_id == user_id, Product.status == ProductStatus.published)
                .order_by(Favorite.created_at.desc())
            )
        ).all()
    )
    return FavoritesOut(product_ids=[str(i) for i in ids], products=await catalog.summaries(session, ids, ctx))


@router.get("/favorites", response_model=FavoritesOut)
async def list_favorites(
    ctx: StoreContext = Depends(store_context),
    auth: AuthContext = Depends(current_customer),
    session: AsyncSession = Depends(get_session),
):
    return await _favorites_out(session, auth.user.id, ctx)


async def _add_favorites(session: AsyncSession, user_id: uuid.UUID, product_ids: list[uuid.UUID]) -> None:
    from sqlalchemy.dialects.postgresql import insert

    valid = (
        await session.scalars(
            select(Product.id).where(Product.id.in_(product_ids), Product.status == ProductStatus.published)
        )
    ).all()
    for pid in valid:
        await session.execute(insert(Favorite).values(user_id=user_id, product_id=pid).on_conflict_do_nothing())


@router.put("/favorites/{product_id}", response_model=OkResponse, summary="Добавить в избранное (идемпотентно)")
async def add_favorite(
    product_id: uuid.UUID, auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)
):
    exists = await session.scalar(
        select(Product.id).where(Product.id == product_id, Product.status == ProductStatus.published)
    )
    if exists is None:
        raise NotFoundError("Товар не найден")
    await _add_favorites(session, auth.user.id, [product_id])
    await session.commit()
    return OkResponse()


@router.delete("/favorites/{product_id}", response_model=OkResponse)
async def remove_favorite(
    product_id: uuid.UUID, auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)
):
    await session.execute(delete(Favorite).where(Favorite.user_id == auth.user.id, Favorite.product_id == product_id))
    await session.commit()
    return OkResponse()


@router.post("/favorites/merge", response_model=FavoritesOut, summary="Объединить локальное избранное с аккаунтом")
async def merge_favorites(
    body: FavoritesMerge,
    ctx: StoreContext = Depends(store_context),
    auth: AuthContext = Depends(current_customer),
    session: AsyncSession = Depends(get_session),
):
    ids = []
    for raw in body.product_ids:
        try:
            ids.append(uuid.UUID(raw))
        except ValueError:
            continue
    await _add_favorites(session, auth.user.id, ids)
    await session.commit()
    return await _favorites_out(session, auth.user.id, ctx)


# ── Consents & personal data (152-ФЗ) ────────────────────────────────────────


@router.get("/consents", response_model=list[ConsentStatus])
async def list_consents(auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)):
    out = []
    for consent_type in ConsentType:
        row = await session.scalar(
            select(CustomerConsent)
            .where(CustomerConsent.user_id == auth.user.id, CustomerConsent.consent_type == consent_type)
            .order_by(CustomerConsent.created_at.desc())
            .limit(1)
        )
        out.append(
            ConsentStatus(
                type=consent_type,
                granted=bool(row and row.granted and row.withdrawn_at is None),
                document_version=row.document_version if row else None,
                updated_at=(row.withdrawn_at or row.created_at) if row else None,
            )
        )
    return out


@router.put(
    "/consents/marketing", response_model=OkResponse, summary="Дать или отозвать согласие на рекламные рассылки"
)
async def set_marketing_consent(
    body: MarketingConsentUpdate,
    request: Request,
    auth: AuthContext = Depends(current_customer),
    session: AsyncSession = Depends(get_session),
):
    consent_type = ConsentType.marketing_email if body.channel == "email" else ConsentType.marketing_sms
    await consents.withdraw(session, user_id=auth.user.id, consent_type=consent_type)
    if body.granted:
        await consents.record_consent(
            session,
            consent_type=consent_type,
            granted=True,
            subject=auth.user.email,
            source="profile",
            user_id=auth.user.id,
            ip=end_user_ip(request),
            user_agent=request.headers.get("user-agent"),
        )
    await session.commit()
    return OkResponse()


@router.post(
    "/privacy/requests",
    response_model=DataRequestOut,
    status_code=status.HTTP_201_CREATED,
    summary="Запрос субъекта ПДн: доступ, удаление, уточнение, блокирование, отзыв согласия",
)
async def create_data_request(
    body: DataRequestIn,
    ctx: StoreContext = Depends(store_context),
    auth: AuthContext = Depends(current_customer),
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("privacy_request", 5, 3600)),
):
    dsr = await compliance.create_data_request(
        session, user=auth.user, type_=body.type, details=body.details, locale=ctx.locale
    )
    await session.commit()
    return _dsr_out(dsr)


@router.get("/privacy/requests", response_model=list[DataRequestOut])
async def list_data_requests(
    auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)
):
    rows = await session.scalars(
        select(DataSubjectRequest)
        .where(DataSubjectRequest.user_id == auth.user.id)
        .order_by(DataSubjectRequest.created_at.desc())
    )
    return [_dsr_out(r) for r in rows.all()]


@router.get("/privacy/export", summary="Выгрузка моих персональных данных (JSON)")
async def export_my_data(
    auth: AuthContext = Depends(current_customer),
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("privacy_export", 5, 3600)),
) -> dict:
    return await compliance.export_user_data(session, auth.user)


def _dsr_out(r: DataSubjectRequest) -> DataRequestOut:
    return DataRequestOut(
        id=str(r.id), type=r.type, status=r.status, created_at=r.created_at, due_at=r.due_at, resolution=r.resolution
    )
