"""Admin API (``/api/v1/admin``). Every route requires an admin-audience token and an explicit permission."""

import uuid
from datetime import date, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, Query, UploadFile, status
from pydantic import Field
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import NotFoundError, ValidationFailed
from app.core.schemas import CamelModel, Page
from app.db.session import get_session
from app.db.utils import paginate
from app.integrations.payments import ONLINE_PROVIDERS
from app.integrations.shipping import PROVIDERS as SHIPPING_PROVIDERS
from app.modules.admin.audit import Actor, diff, record, snapshot
from app.modules.admin.models import AuditLog
from app.modules.analytics import service as analytics
from app.modules.auth.deps import AdminContext, current_admin, require
from app.modules.auth.permissions import P
from app.modules.auth.router import admin_router as admin_auth_router
from app.modules.catalog.admin_router import router as catalog_router
from app.modules.catalog.models import ProductVariant
from app.modules.compliance import service as compliance
from app.modules.compliance.models import (
    CustomerConsent,
    LegalDocument,
    MarkingCode,
    MarkingCodeStatus,
    MerchantLegalProfile,
)
from app.modules.content.admin_router import router as content_router
from app.modules.inventory.admin_router import router as inventory_router
from app.modules.inventory.admin_router import warehouses_router
from app.modules.orders.admin_router import router as orders_router
from app.modules.promotions.admin_router import router as promotions_router
from app.modules.returns.admin_router import router as returns_router
from app.modules.users.admin_router import customers_router, privacy_router, staff_router
from app.modules.wardrobe.router import admin_router as wardrobe_router

router = APIRouter()
for sub in (
    admin_auth_router,
    catalog_router,
    inventory_router,
    warehouses_router,
    orders_router,
    returns_router,
    customers_router,
    privacy_router,
    staff_router,
    promotions_router,
    content_router,
    wardrobe_router,
):
    router.include_router(sub)

misc = APIRouter()


# ── Me ───────────────────────────────────────────────────────────────────────


class AdminMe(CamelModel):
    id: uuid.UUID
    email: str
    first_name: str
    last_name: str
    roles: list[str]
    permissions: list[str]


@misc.get(
    "/me", response_model=AdminMe, tags=["admin: auth"], summary="Текущий администратор и его права (для меню админки)"
)
async def admin_me(admin: AdminContext = Depends(current_admin)):
    return AdminMe(
        id=admin.user.id,
        email=admin.user.email,
        first_name=admin.user.first_name,
        last_name=admin.user.last_name,
        roles=sorted(admin.actor.role_codes),
        permissions=sorted(admin.actor.permissions),
    )


# ── Dashboard & analytics ────────────────────────────────────────────────────


def _period(date_from: date | None, date_to: date | None, default_days: int = 30) -> tuple[date, date]:
    today = datetime.now(analytics.tz()).date()
    date_to = date_to or today
    date_from = date_from or (date_to - timedelta(days=default_days - 1))
    if date_from > date_to or (date_to - date_from).days > 366:
        raise ValidationFailed("Некорректный период (максимум 366 дней)", field_errors={"dateFrom": ["invalid"]})
    return date_from, date_to


@misc.get("/dashboard/summary", tags=["admin: analytics"], summary="Сводка для главной страницы админки")
async def dashboard_summary(
    date_from: date | None = None,
    date_to: date | None = None,
    session: AsyncSession = Depends(get_session),
    _: Actor = Depends(require(P.dashboard_read)),
) -> dict:
    return await analytics.summary(session, *_period(date_from, date_to))


@misc.get("/analytics/sales", tags=["admin: analytics"], summary="Продажи по дням")
async def sales(
    date_from: date | None = None,
    date_to: date | None = None,
    session: AsyncSession = Depends(get_session),
    _: Actor = Depends(require(P.analytics_read)),
) -> dict:
    return await analytics.sales_series(session, *_period(date_from, date_to))


@misc.get("/analytics/top-products", tags=["admin: analytics"])
async def top_products(
    date_from: date | None = None,
    date_to: date | None = None,
    limit: int = Query(20, ge=1, le=100),
    session: AsyncSession = Depends(get_session),
    _: Actor = Depends(require(P.analytics_read)),
) -> list[dict]:
    return await analytics.top_products(session, *_period(date_from, date_to), limit=limit)


# ── Audit log ────────────────────────────────────────────────────────────────


class AuditOut(CamelModel):
    id: uuid.UUID
    actor_user_id: uuid.UUID | None
    actor_email: str | None
    action: str
    category: str
    entity_type: str | None
    entity_id: str | None
    result: str
    changes: dict
    ip_address: str | None
    request_id: str | None
    created_at: datetime


@misc.get("/audit-logs", response_model=Page[AuditOut], tags=["admin: audit"])
async def audit_logs(
    actor_user_id: uuid.UUID | None = None,
    action: str | None = None,
    entity_type: str | None = None,
    entity_id: str | None = None,
    category: str | None = None,
    result: Literal["success", "denied", "failed"] | None = None,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=200)] = 50,
    session: AsyncSession = Depends(get_session),
    _: Actor = Depends(require(P.audit_read)),
):
    stmt = select(AuditLog)
    for column, value in (
        (AuditLog.actor_user_id, actor_user_id),
        (AuditLog.entity_type, entity_type),
        (AuditLog.entity_id, entity_id),
        (AuditLog.category, category),
        (AuditLog.result, result),
    ):
        if value is not None:
            stmt = stmt.where(column == value)
    if action:
        stmt = stmt.where(AuditLog.action.startswith(action))
    if date_from:
        stmt = stmt.where(AuditLog.created_at >= date_from)
    if date_to:
        stmt = stmt.where(AuditLog.created_at < date_to)
    items, total = await paginate(session, stmt.order_by(AuditLog.created_at.desc()), page, page_size)
    return Page(
        items=[
            AuditOut.model_validate(
                {
                    **{c: getattr(a, c) for c in AuditOut.model_fields},
                    "ip_address": str(a.ip_address) if a.ip_address else None,
                }
            )
            for a in items
        ],
        page=page,
        page_size=page_size,
        total=total,
    )


# ── Compliance ───────────────────────────────────────────────────────────────

compliance_tag = "admin: compliance"
PROFILE_FIELDS = [
    "entity_type",
    "jurisdiction",
    "legal_name",
    "brand_owner_name",
    "tax_id",
    "registration_number",
    "kpp",
    "legal_address",
    "postal_address",
    "tax_system",
    "vat_payer",
    "default_vat_code",
    "support_email",
    "support_phone",
    "pd_operator_registry_number",
    "data_storage_location",
    "marking_participant_registered",
    "is_verified",
    "verified_by",
    "notes",
]


class MerchantProfileIn(CamelModel):
    entity_type: Literal["unknown", "ooo", "ip", "self_employed", "foreign_company", "other"] | None = None
    jurisdiction: str | None = Field(None, pattern=r"^[A-Z]{2}$")
    legal_name: str | None = Field(None, max_length=300)
    brand_owner_name: str | None = Field(None, max_length=300)
    tax_id: str | None = Field(None, max_length=20)
    registration_number: str | None = Field(None, max_length=30)
    kpp: str | None = Field(None, max_length=9)
    legal_address: str | None = Field(None, max_length=500)
    postal_address: str | None = Field(None, max_length=500)
    tax_system: Literal["osn", "usn_income", "usn_income_outcome", "esn", "patent", "npd", "foreign"] | None = None
    vat_payer: bool | None = None
    default_vat_code: Literal["none", "vat0", "vat5", "vat7", "vat10", "vat20"] | None = None
    support_email: str | None = Field(None, max_length=254)
    support_phone: str | None = Field(None, max_length=20)
    pd_operator_registry_number: str | None = Field(None, max_length=60)
    data_storage_location: str | None = Field(None, max_length=200)
    marking_participant_registered: bool | None = None
    is_verified: bool | None = Field(None, description="Ставится только после проверки юристом")
    verified_by: str | None = Field(None, max_length=200)
    notes: str | None = Field(None, max_length=5000)


@misc.get("/compliance/merchant-profile", tags=[compliance_tag])
async def get_merchant_profile(
    session: AsyncSession = Depends(get_session), _: Actor = Depends(require(P.compliance_read))
) -> dict:
    profile = await session.scalar(select(MerchantLegalProfile).where(MerchantLegalProfile.is_active.is_(True)))
    if profile is None:
        raise NotFoundError("Профиль продавца не создан")
    return {
        **snapshot(profile, PROFILE_FIELDS),
        "id": str(profile.id),
        "verifiedAt": profile.verified_at.isoformat() if profile.verified_at else None,
    }


@misc.patch(
    "/compliance/merchant-profile", tags=[compliance_tag], summary="Юридический профиль продавца (MerchantLegalProfile)"
)
async def update_merchant_profile(
    body: MerchantProfileIn,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.compliance_manage)),
) -> dict:
    profile = await session.scalar(
        select(MerchantLegalProfile).where(MerchantLegalProfile.is_active.is_(True)).with_for_update()
    )
    if profile is None:
        profile = MerchantLegalProfile(is_active=True)
        session.add(profile)
    before = snapshot(profile, PROFILE_FIELDS)
    data = body.model_dump(exclude_unset=True)
    if data.get("is_verified") and not (data.get("verified_by") or profile.verified_by):
        raise ValidationFailed("Укажите, кто проверил профиль", field_errors={"verifiedBy": ["required"]})
    for key, value in data.items():
        setattr(profile, key, value)
    if data.get("is_verified"):
        profile.verified_at = datetime.now().astimezone()
    await session.flush()
    await record(
        session,
        actor,
        "merchant_profile.update",
        entity_type="merchant_legal_profile",
        entity_id=profile.id,
        category="security",
        changes=diff(before, snapshot(profile, PROFILE_FIELDS)),
    )
    await session.commit()
    return await get_merchant_profile(session, actor)


class LegalDocumentIn(CamelModel):
    kind: Literal["privacy_policy", "personal_data_consent", "terms_of_sale", "marketing_consent"]
    version: str = Field(max_length=20, pattern=r"^[0-9A-Za-z._-]+$")
    title: str = Field(max_length=200)
    body: str = Field(max_length=200_000)
    url: str | None = Field(None, max_length=500)
    is_legally_approved: bool = False
    make_current: bool = True


class LegalDocumentOut(CamelModel):
    id: uuid.UUID
    kind: str
    version: str
    title: str
    url: str | None
    is_current: bool
    is_legally_approved: bool
    published_at: datetime | None
    created_at: datetime


@misc.get("/compliance/legal-documents", response_model=list[LegalDocumentOut], tags=[compliance_tag])
async def list_legal_documents(
    session: AsyncSession = Depends(get_session), _: Actor = Depends(require(P.compliance_read))
):
    rows = (
        await session.scalars(select(LegalDocument).order_by(LegalDocument.kind, LegalDocument.created_at.desc()))
    ).all()
    return [LegalDocumentOut.model_validate(d) for d in rows]


@misc.post(
    "/compliance/legal-documents",
    response_model=LegalDocumentOut,
    status_code=status.HTTP_201_CREATED,
    tags=[compliance_tag],
    summary="Новая версия политики / согласия / оферты (версии не перезаписываются)",
)
async def publish_legal_document(
    body: LegalDocumentIn,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.compliance_manage)),
):
    if await session.scalar(
        select(LegalDocument.id).where(LegalDocument.kind == body.kind, LegalDocument.version == body.version)
    ):
        from app.core.errors import ConflictError

        raise ConflictError("Такая версия уже существует", code="version_exists")
    if body.make_current:
        await session.execute(update(LegalDocument).where(LegalDocument.kind == body.kind).values(is_current=False))
    doc = LegalDocument(
        kind=body.kind,
        version=body.version,
        title=body.title,
        body=body.body,
        url=body.url,
        is_legally_approved=body.is_legally_approved,
        is_current=body.make_current,
        published_at=datetime.now().astimezone() if body.make_current else None,
    )
    session.add(doc)
    await session.flush()
    await record(
        session,
        actor,
        "legal_document.publish",
        entity_type="legal_document",
        entity_id=doc.id,
        changes={"kind": body.kind, "version": body.version, "current": body.make_current},
    )
    await session.commit()
    return LegalDocumentOut.model_validate(doc)


@misc.get("/compliance/readiness", tags=[compliance_tag], summary="Чек-лист готовности к запуску продаж")
async def readiness(
    session: AsyncSession = Depends(get_session), _: Actor = Depends(require(P.compliance_read))
) -> dict:
    checks = await compliance.readiness(session)
    return {"ready": all(c["ok"] for c in checks), "checks": checks}


@misc.get("/compliance/consents", tags=[compliance_tag], summary="Журнал согласий (без ПДн, ключ субъекта — хеш)")
async def consents_log(
    consent_type: str | None = None,
    user_id: uuid.UUID | None = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=200)] = 50,
    session: AsyncSession = Depends(get_session),
    _: Actor = Depends(require(P.compliance_read)),
) -> dict:
    stmt = select(CustomerConsent)
    if consent_type:
        stmt = stmt.where(CustomerConsent.consent_type == consent_type)
    if user_id:
        stmt = stmt.where(CustomerConsent.user_id == user_id)
    items, total = await paginate(session, stmt.order_by(CustomerConsent.created_at.desc()), page, page_size)
    return {
        "items": [
            {
                "id": str(c.id),
                "userId": str(c.user_id) if c.user_id else None,
                "orderId": str(c.order_id) if c.order_id else None,
                "subjectKey": c.subject_key,
                "type": c.consent_type,
                "granted": c.granted,
                "documentVersion": c.document_version,
                "source": c.source,
                "createdAt": c.created_at.isoformat(),
                "withdrawnAt": c.withdrawn_at.isoformat() if c.withdrawn_at else None,
            }
            for c in items
        ],
        "page": page,
        "pageSize": page_size,
        "total": total,
    }


@misc.post("/compliance/retention/run", tags=[compliance_tag], summary="Запустить очистку по срокам хранения сейчас")
async def run_retention(
    session: AsyncSession = Depends(get_session), actor: Actor = Depends(require(P.compliance_manage))
) -> dict:
    stats = await compliance.apply_retention(session)
    await record(session, actor, "retention.run", category="data_access", changes=stats)
    await session.commit()
    return stats


# ── Marking codes («Честный знак») ───────────────────────────────────────────


class MarkingImportIn(CamelModel):
    variant_id: uuid.UUID
    codes: list[str] = Field(min_length=1, max_length=5000)


class MarkingStatusIn(CamelModel):
    status: Literal["received", "written_off"]
    comment: str = Field(min_length=3, max_length=300)


@misc.post(
    "/marking-codes/import",
    tags=[compliance_tag],
    status_code=status.HTTP_201_CREATED,
    summary="Загрузить коды маркировки для варианта (ввод в оборот/приёмка)",
)
async def import_marking_codes(
    body: MarkingImportIn,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.marking_manage)),
) -> dict:
    variant = await session.get(ProductVariant, body.variant_id)
    if variant is None:
        raise NotFoundError("Вариант не найден")
    codes = list(dict.fromkeys(c.strip() for c in body.codes if c.strip()))
    existing = set((await session.scalars(select(MarkingCode.code).where(MarkingCode.code.in_(codes)))).all())
    now = datetime.now().astimezone().isoformat()
    created = 0
    for code in codes:
        if code in existing or len(code) > 255:
            continue
        gtin = code[2:16] if code.startswith("01") and code[2:16].isdigit() else None
        session.add(
            MarkingCode(
                variant_id=variant.id,
                code=code,
                gtin=gtin,
                status=MarkingCodeStatus.received,
                history=[{"status": "received", "at": now}],
            )
        )
        created += 1
    await record(
        session,
        actor,
        "marking.import",
        entity_type="product_variant",
        entity_id=variant.id,
        changes={"created": created, "duplicates": len(existing)},
    )
    await session.commit()
    return {"created": created, "skippedDuplicates": len(existing)}


@misc.get("/marking-codes", tags=[compliance_tag])
async def list_marking_codes(
    variant_id: uuid.UUID | None = None,
    status_: Annotated[str | None, Query(alias="status")] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=500)] = 100,
    session: AsyncSession = Depends(get_session),
    _: Actor = Depends(require(P.marking_manage)),
) -> dict:
    stmt = select(MarkingCode)
    if variant_id:
        stmt = stmt.where(MarkingCode.variant_id == variant_id)
    if status_:
        stmt = stmt.where(MarkingCode.status == status_)
    items, total = await paginate(session, stmt.order_by(MarkingCode.created_at.desc()), page, page_size)
    summary = dict((await session.execute(select(MarkingCode.status, func.count()).group_by(MarkingCode.status))).all())
    return {
        "items": [
            {
                "id": str(m.id),
                "variantId": str(m.variant_id),
                "code": m.code,
                "gtin": m.gtin,
                "status": m.status,
                "orderItemId": str(m.order_item_id) if m.order_item_id else None,
                "gisMtStatus": m.gis_mt_status,
                "history": m.history,
            }
            for m in items
        ],
        "page": page,
        "pageSize": page_size,
        "total": total,
        "summary": summary,
        "integration": "not_connected",
    }


@misc.post("/marking-codes/{code_id}/status", tags=[compliance_tag], summary="Списание / возврат кода в оборот")
async def set_marking_status(
    code_id: uuid.UUID,
    body: MarkingStatusIn,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.marking_manage)),
) -> dict:
    code = await session.scalar(select(MarkingCode).where(MarkingCode.id == code_id).with_for_update())
    if code is None:
        raise NotFoundError("Код не найден")
    allowed = {"received": {"returned"}, "written_off": {"received", "returned"}}
    if code.status not in allowed[body.status]:
        from app.core.errors import ConflictError

        raise ConflictError(f"Переход {code.status} → {body.status} недопустим", code="invalid_marking_transition")
    previous = code.status
    code.status = body.status
    code.history = [
        *code.history,
        {"status": body.status, "at": datetime.now().astimezone().isoformat(), "comment": body.comment},
    ]
    await record(
        session,
        actor,
        "marking.status",
        entity_type="marking_code",
        entity_id=code.id,
        changes={"from": previous, "to": body.status, "comment": body.comment},
    )
    await session.commit()
    return {"id": str(code.id), "status": code.status}


# ── Integrations status ──────────────────────────────────────────────────────


@misc.get(
    "/integrations", tags=["admin: store settings"], summary="Статус внешних интеграций (готово / тест / не подключено)"
)
async def integrations(_: Actor = Depends(require(P.settings_read))) -> dict:
    s = get_settings()
    return {
        "payments": [
            {"code": p.code, "configured": p.is_configured(), "status": p.status} for p in ONLINE_PROVIDERS.values()
        ],
        "shipping": [
            {"code": code, "configured": p.is_configured(), "status": p.status}
            for code, p in SHIPPING_PROVIDERS.items()
        ],
        "fiscalization": {
            "status": "via_acquirer" if s.yookassa_send_receipt else "not_configured",
            "note": "Чеки 54-ФЗ: через сервис провайдера (ЮKassa) или отдельную онлайн-кассу — требует договора",
        },
        "markingChestnyZnak": {
            "status": "not_connected",
            "note": "Учёт кодов реализован; обмен с ГИС МТ требует регистрации участника и API-токена",
        },
        "sms": {"status": "not_connected"},
        "email": {"status": s.email_backend},
        "storage": {"status": s.storage_backend},
    }


router.include_router(misc)

_ = (UploadFile, File)
