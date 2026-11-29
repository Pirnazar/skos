"""152-ФЗ mechanisms: data-subject requests, export, anonymization, retention; launch readiness checks.

These are technical mechanisms only. Deadlines, retention periods and legal bases must be confirmed by a
lawyer for the actual seller and sales model (see docs/legal-readiness.md).
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.integrations.payments import ONLINE_PROVIDERS
from app.modules.admin.audit import Actor
from app.modules.admin.audit import record as audit
from app.modules.admin.models import AuditLog
from app.modules.auth.service import revoke_all_sessions
from app.modules.cart.models import Cart
from app.modules.compliance.models import (
    ConsentType,
    CustomerConsent,
    DataRequestStatus,
    DataRequestType,
    DataSubjectRequest,
    LegalDocument,
    LegalDocumentKind,
    MerchantLegalProfile,
)
from app.modules.content.models import StoreSetting
from app.modules.notifications.models import Notification
from app.modules.notifications.service import enqueue_email
from app.modules.orders.models import Order, OrderStatus
from app.modules.payments.models import FiscalReceipt, PaymentMethod, ReceiptStatus
from app.modules.users.models import Address, CustomerProfile, Favorite, User, UserActionToken, UserSession, UserStatus
from app.modules.wardrobe.service import erase_user_data as erase_virtual_wardrobe
from app.modules.wardrobe.service import export_user_data as export_virtual_wardrobe

RESPONSE_BUSINESS_DAYS = 10  # 152-ФЗ ст. 14, 20 (ред. 2022) — confirm with a lawyer
ANONYMIZED = "anonymized"


def business_days_from(start: datetime, days: int) -> datetime:
    current = start
    added = 0
    while added < days:
        current += timedelta(days=1)
        if current.weekday() < 5:
            added += 1
    return current


async def create_data_request(
    session: AsyncSession, *, user: User | None, type_: str, details: str, locale: str = "ru", email: str | None = None
) -> DataSubjectRequest:
    now = datetime.now(UTC)
    contact = user.email if user else (email or "")
    dsr = DataSubjectRequest(
        user_id=user.id if user else None,
        contact_email=contact,
        type=type_,
        details=details[:2000],
        due_at=business_days_from(now, RESPONSE_BUSINESS_DAYS),
    )
    session.add(dsr)
    if type_ == DataRequestType.restriction and user is not None:
        user.pd_processing_restricted = True
    if type_ == DataRequestType.consent_withdrawal and user is not None:
        await session.execute(
            update(CustomerConsent)
            .where(
                CustomerConsent.user_id == user.id,
                CustomerConsent.withdrawn_at.is_(None),
                CustomerConsent.consent_type.in_([ConsentType.marketing_email, ConsentType.marketing_sms]),
            )
            .values(withdrawn_at=now)
        )
    enqueue_email(
        session,
        to=contact,
        template="data_request_received",
        locale=locale,
        params={"type": type_, "due": dsr.due_at.date().isoformat()},
        user_id=user.id if user else None,
    )
    await session.flush()
    return dsr


async def export_user_data(session: AsyncSession, user: User) -> dict:
    profile = await session.get(CustomerProfile, user.id)
    addresses = (await session.scalars(select(Address).where(Address.user_id == user.id))).all()
    orders = (await session.scalars(select(Order).where(Order.user_id == user.id).order_by(Order.created_at))).all()
    consents = (await session.scalars(select(CustomerConsent).where(CustomerConsent.user_id == user.id))).all()
    favorites = (await session.scalars(select(Favorite.product_id).where(Favorite.user_id == user.id))).all()
    return {
        "generatedAt": datetime.now(UTC).isoformat(),
        "account": {
            "id": str(user.id),
            "email": user.email,
            "phone": user.phone,
            "firstName": user.first_name,
            "lastName": user.last_name,
            "createdAt": user.created_at.isoformat(),
            "emailVerified": user.email_verified_at is not None,
            "locale": profile.preferred_locale if profile else None,
            "birthDate": profile.birth_date.isoformat() if profile and profile.birth_date else None,
        },
        "addresses": [
            {
                "label": a.label,
                "recipientName": a.recipient_name,
                "phone": a.phone,
                "country": a.country,
                "region": a.region,
                "city": a.city,
                "addressLine": a.address_line,
                "postalCode": a.postal_code,
            }
            for a in addresses
        ],
        "orders": [
            {
                "number": o.number,
                "createdAt": o.created_at.isoformat(),
                "status": o.status,
                "total": {"amount": o.total_amount, "currency": o.currency},
                "recipient": {"name": o.customer_name, "phone": o.customer_phone, "email": o.customer_email},
                "address": o.shipping_address,
                "items": [{"name": i.product_name, "sku": i.sku, "quantity": i.quantity} for i in o.items],
            }
            for o in orders
        ],
        "consents": [
            {
                "type": c.consent_type,
                "granted": c.granted,
                "documentVersion": c.document_version,
                "createdAt": c.created_at.isoformat(),
                "withdrawnAt": c.withdrawn_at.isoformat() if c.withdrawn_at else None,
                "source": c.source,
            }
            for c in consents
        ],
        "favorites": [str(f) for f in favorites],
        "virtualWardrobe": await export_virtual_wardrobe(session, user.id),
    }


def _anonymize_order(order: Order, now: datetime) -> None:
    order.customer_first_name = ANONYMIZED
    order.customer_last_name = ""
    order.customer_email = ""
    order.customer_phone = ""
    address = dict(order.shipping_address or {})
    for key in ("city", "addressLine", "postalCode"):
        if key in address:
            address[key] = ""
    order.shipping_address = address
    order.comment = ""
    order.access_token_hash = None
    order.anonymized_at = now


async def anonymize_user(session: AsyncSession, user: User, actor: Actor, *, include_orders: bool) -> None:
    """Deletes/obfuscates the account's personal data. Orders keep financial data (accounting retention);
    their PII is anonymized only if ``include_orders`` (decided per retention policy)."""
    now = datetime.now(UTC)
    await revoke_all_sessions(session, user.id, "account_deleted")
    await session.execute(delete(Address).where(Address.user_id == user.id))
    await session.execute(delete(Favorite).where(Favorite.user_id == user.id))
    await session.execute(delete(Cart).where(Cart.user_id == user.id))
    await session.execute(delete(UserActionToken).where(UserActionToken.user_id == user.id))
    await erase_virtual_wardrobe(session, user.id)
    await session.execute(
        update(CustomerConsent)
        .where(CustomerConsent.user_id == user.id, CustomerConsent.withdrawn_at.is_(None))
        .values(withdrawn_at=now)
    )
    profile = await session.get(CustomerProfile, user.id)
    if profile is not None:
        profile.birth_date = None
    user.email = f"deleted-{user.id}@anonymized.invalid"
    user.phone = None
    user.first_name = ""
    user.last_name = ""
    user.password_hash = None
    user.mfa_secret_encrypted = None
    user.status = UserStatus.deleted
    user.anonymized_at = now
    if include_orders:
        for order in (await session.scalars(select(Order).where(Order.user_id == user.id))).all():
            _anonymize_order(order, now)
    await audit(
        session,
        actor,
        "customer.anonymized",
        entity_type="user",
        entity_id=user.id,
        category="data_access",
        changes={"includeOrders": include_orders},
    )


async def apply_retention(session: AsyncSession, now: datetime | None = None) -> dict[str, int]:
    """Periodic cleanup per the ``data_retention`` store setting."""
    now = now or datetime.now(UTC)
    setting = await session.get(StoreSetting, "data_retention")
    policy = setting.value if setting else {}
    stats: dict[str, int] = {}

    result = await session.execute(delete(Cart).where(Cart.user_id.is_(None), Cart.expires_at < now))
    stats["guest_carts"] = result.rowcount or 0
    session_days = int(policy.get("sessionDays", 30))
    result = await session.execute(
        delete(UserSession).where(UserSession.expires_at < now - timedelta(days=session_days))
    )
    stats["sessions"] = result.rowcount or 0
    result = await session.execute(delete(UserActionToken).where(UserActionToken.expires_at < now - timedelta(days=1)))
    stats["action_tokens"] = result.rowcount or 0
    from app.modules.checkout.models import IdempotencyRecord

    result = await session.execute(delete(IdempotencyRecord).where(IdempotencyRecord.expires_at < now))
    stats["idempotency_records"] = result.rowcount or 0
    notification_days = int(policy.get("notificationDays", 180))
    result = await session.execute(
        delete(Notification).where(Notification.created_at < now - timedelta(days=notification_days))
    )
    stats["notifications"] = result.rowcount or 0

    # Orders: PII of guest orders is anonymized after the retention period (financial data stays).
    cutoffs = {
        "unpaid": now - timedelta(days=365 * int(policy.get("unpaidOrderPiiYears", 1))),
        "all": now - timedelta(days=365 * int(policy.get("orderPiiYears", 5))),
    }
    orders = (
        await session.scalars(
            select(Order)
            .where(
                Order.anonymized_at.is_(None),
                (
                    (Order.status == OrderStatus.cancelled)
                    & (Order.paid_amount == 0)
                    & (Order.created_at < cutoffs["unpaid"])
                )
                | (Order.created_at < cutoffs["all"]),
            )
            .limit(500)
        )
    ).all()
    for order in orders:
        _anonymize_order(order, now)
    stats["orders_anonymized"] = len(orders)

    audit_years = int(policy.get("auditLogYears", 3))
    result = await session.execute(
        delete(AuditLog).where(AuditLog.created_at < now - timedelta(days=365 * audit_years))
    )
    stats["audit_logs"] = result.rowcount or 0
    await session.commit()
    return stats


async def readiness(session: AsyncSession) -> list[dict]:
    """Launch checklist computed from configuration. ``ok`` false = blocking until resolved."""
    settings = get_settings()
    profile = await session.scalar(select(MerchantLegalProfile).where(MerchantLegalProfile.is_active.is_(True)))
    docs = {
        d.kind: d
        for d in (await session.scalars(select(LegalDocument).where(LegalDocument.is_current.is_(True)))).all()
    }
    online_methods = (
        await session.scalars(
            select(PaymentMethod).where(PaymentMethod.kind == "online", PaymentMethod.is_enabled.is_(True))
        )
    ).all()
    real_online = [m for m in online_methods if m.provider in ("yookassa", "tbank")]
    checklist_row = await session.get(StoreSetting, "launch_checklist")
    checklist = dict(checklist_row.value) if checklist_row else {}
    pending_receipts = await session.scalar(
        select(func.count()).select_from(FiscalReceipt).where(FiscalReceipt.status == ReceiptStatus.pending)
    )

    def item(key: str, ok: bool, title: str, note: str = "") -> dict:
        return {"key": key, "ok": ok, "title": title, "note": note}

    checks = [
        item(
            "seller_profile",
            bool(profile and profile.is_verified and profile.entity_type != "unknown"),
            "Юридическое лицо-продавец подтверждено юристом",
            "MerchantLegalProfile.is_verified; юрисдикция и форма продавца не предполагаются автоматически",
        ),
        item(
            "pd_operator_registry",
            bool(profile and profile.pd_operator_registry_number),
            "Уведомление Роскомнадзора об обработке ПДн подано (реестр операторов)",
        ),
        item(
            "data_localization",
            bool(profile and profile.data_storage_location),
            "Подтверждено место хранения ПДн граждан РФ (локализация, 152-ФЗ ст. 18 ч. 5)",
        ),
    ]
    for kind in LegalDocumentKind:
        doc = docs.get(kind)
        checks.append(
            item(
                f"doc_{kind}",
                bool(doc and doc.is_legally_approved),
                f"Документ «{kind}» опубликован и утверждён юристом",
            )
        )
    checks += [
        item(
            "payments_provider",
            any(ONLINE_PROVIDERS[m.provider].is_configured() for m in real_online),
            "Подключён реальный платёжный провайдер (договор + ключи)",
            "Mock-провайдер в production запрещён",
        ),
        item(
            "payments_sandbox_verified",
            bool(checklist.get("paymentsSandboxVerified")),
            "Интеграция эквайринга проверена в тестовой среде провайдера",
            "Отмечается вручную (PUT /admin/settings/launch_checklist) после прогона оплаты/возврата в песочнице",
        ),
        item(
            "fiscalization",
            bool(settings.yookassa_send_receipt) and not pending_receipts,
            "Фискализация (54-ФЗ) настроена: онлайн-касса / чеки провайдера",
            f"Неотправленных чеков: {pending_receipts or 0}",
        ),
        item(
            "marking",
            bool(profile and profile.marking_participant_registered and settings.chestny_znak_token),
            "Регистрация в «Честном знаке» и интеграция ГИС МТ",
            "Интеграция не реализована — требуется подключение",
        ),
        item("https", settings.is_production, "HTTPS и HSTS через Nginx в production"),
    ]
    return checks


async def mark_request(
    session: AsyncSession, dsr: DataSubjectRequest, status: DataRequestStatus, actor: Actor, resolution: str | None
) -> None:
    dsr.status = status
    dsr.handled_by = actor.user_id
    dsr.resolution = resolution
    if status in (DataRequestStatus.completed, DataRequestStatus.rejected):
        dsr.completed_at = datetime.now(UTC)
    await audit(
        session,
        actor,
        "privacy_request.update",
        entity_type="data_subject_request",
        entity_id=dsr.id,
        category="data_access",
        changes={"status": status, "resolution": resolution},
    )
