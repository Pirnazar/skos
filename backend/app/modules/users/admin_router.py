"""Admin: customers (masked by default, full contacts with customers.pii_read — audited), staff & roles."""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, status
from pydantic import EmailStr, Field, field_validator
from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationFailed
from app.core.schemas import CamelModel, Money, Page
from app.core.security import hash_password
from app.db.session import get_session
from app.db.utils import escape_like, paginate
from app.modules.admin.audit import Actor, record
from app.modules.auth.deps import require
from app.modules.auth.permissions import PRIVILEGED_ROLES, P
from app.modules.auth.schemas import validate_password
from app.modules.auth.service import find_user_by_email, revoke_all_sessions
from app.modules.compliance import service as compliance
from app.modules.compliance.models import CustomerConsent, DataRequestStatus, DataSubjectRequest
from app.modules.orders.admin_router import mask_email, mask_phone
from app.modules.orders.models import Order, PaymentStatus
from app.modules.users.models import Address, Role, User, UserRole, UserStatus

customers_router = APIRouter(prefix="/customers", tags=["admin: customers"])
staff_router = APIRouter(tags=["admin: staff & roles"])
privacy_router = APIRouter(prefix="/privacy-requests", tags=["admin: compliance"])


class CustomerListItem(CamelModel):
    id: uuid.UUID
    name: str
    email: str
    phone: str
    status: str
    orders_count: int
    total_spent: list[Money]
    created_at: datetime
    last_login_at: datetime | None


class CustomerDetail(CustomerListItem):
    email_verified: bool
    blocked_reason: str | None
    pd_processing_restricted: bool
    addresses: list[dict]
    consents: list[dict]


class BlockIn(CamelModel):
    reason: str = Field(min_length=3, max_length=500)


class AnonymizeIn(CamelModel):
    include_orders: bool = Field(
        False, description="Обезличить ПДн и в заказах (с учётом сроков хранения учётных документов)"
    )
    confirm: Literal["ANONYMIZE"]


PAID = (PaymentStatus.paid, PaymentStatus.partially_refunded)


async def _stats(session: AsyncSession, user_ids: list[uuid.UUID]) -> dict[uuid.UUID, tuple[int, list[Money]]]:
    if not user_ids:
        return {}
    counts = dict(
        (
            await session.execute(
                select(Order.user_id, func.count()).where(Order.user_id.in_(user_ids)).group_by(Order.user_id)
            )
        ).all()
    )
    spent: dict[uuid.UUID, list[Money]] = {}
    for uid, currency, total in (
        await session.execute(
            select(Order.user_id, Order.currency, func.sum(Order.paid_amount - Order.refunded_amount))
            .where(Order.user_id.in_(user_ids), Order.payment_status.in_(PAID))
            .group_by(Order.user_id, Order.currency)
        )
    ).all():
        spent.setdefault(uid, []).append(Money(amount=int(total or 0), currency=currency))
    return {uid: (counts.get(uid, 0), spent.get(uid, [])) for uid in user_ids}


def _item(user: User, stats: tuple[int, list[Money]], pii: bool) -> dict:
    return dict(
        id=user.id,
        name=user.full_name,
        email=user.email if pii else mask_email(user.email),
        phone=(user.phone or "") if pii else mask_phone(user.phone or ""),
        status=user.status,
        orders_count=stats[0],
        total_spent=stats[1],
        created_at=user.created_at,
        last_login_at=user.last_login_at,
    )


@customers_router.get("", response_model=Page[CustomerListItem])
async def list_customers(
    q: Annotated[str | None, Query(max_length=100)] = None,
    status_: Annotated[Literal["active", "blocked", "deleted"] | None, Query(alias="status")] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=200)] = 50,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.customers_read)),
):
    stmt = select(User).where(User.is_staff.is_(False))
    if q:
        like = f"%{escape_like(q.strip())}%"
        stmt = stmt.where(
            or_(User.email.ilike(like), User.last_name.ilike(like), User.first_name.ilike(like), User.phone.ilike(like))
        )
    if status_:
        stmt = stmt.where(User.status == status_)
    users, total = await paginate(session, stmt.order_by(User.created_at.desc()), page, page_size)
    stats = await _stats(session, [u.id for u in users])
    pii = actor.can(P.customers_pii_read)
    return Page(
        items=[CustomerListItem(**_item(u, stats[u.id], pii)) for u in users],
        page=page,
        page_size=page_size,
        total=total,
    )


async def _customer(session: AsyncSession, user_id: uuid.UUID) -> User:
    user = await session.get(User, user_id)
    if user is None or user.is_staff:
        raise NotFoundError("Покупатель не найден")
    return user


@customers_router.get(
    "/{user_id}", response_model=CustomerDetail, summary="Карточка покупателя (доступ к ПДн журналируется)"
)
async def get_customer(
    user_id: uuid.UUID, session: AsyncSession = Depends(get_session), actor: Actor = Depends(require(P.customers_read))
):
    user = await _customer(session, user_id)
    pii = actor.can(P.customers_pii_read)
    stats = (await _stats(session, [user.id]))[user.id]
    addresses = []
    if pii:
        addresses = [
            {
                "label": a.label,
                "country": a.country,
                "region": a.region,
                "city": a.city,
                "addressLine": a.address_line,
                "postalCode": a.postal_code,
                "isDefault": a.is_default,
            }
            for a in (await session.scalars(select(Address).where(Address.user_id == user.id))).all()
        ]
        await record(session, actor, "customer.pii_view", entity_type="user", entity_id=user.id, category="data_access")
        await session.commit()
    consents = [
        {
            "type": c.consent_type,
            "granted": c.granted,
            "version": c.document_version,
            "source": c.source,
            "createdAt": c.created_at.isoformat(),
            "withdrawnAt": c.withdrawn_at.isoformat() if c.withdrawn_at else None,
        }
        for c in (
            await session.scalars(
                select(CustomerConsent)
                .where(CustomerConsent.user_id == user.id)
                .order_by(CustomerConsent.created_at.desc())
            )
        ).all()
    ]
    return CustomerDetail(
        **_item(user, stats, pii),
        email_verified=user.email_verified_at is not None,
        blocked_reason=user.blocked_reason,
        pd_processing_restricted=user.pd_processing_restricted,
        addresses=addresses,
        consents=consents,
    )


@customers_router.post("/{user_id}/block", response_model=CustomerDetail)
async def block_customer(
    user_id: uuid.UUID,
    body: BlockIn,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.customers_manage)),
):
    user = await _customer(session, user_id)
    if user.status == UserStatus.deleted:
        raise ConflictError("Аккаунт удалён", code="account_deleted")
    user.status, user.blocked_reason = UserStatus.blocked, body.reason
    await revoke_all_sessions(session, user.id, "blocked")
    await record(
        session, actor, "customer.block", entity_type="user", entity_id=user.id, changes={"reason": body.reason}
    )
    await session.commit()
    return await get_customer(user_id, session, actor)


@customers_router.post("/{user_id}/unblock", response_model=CustomerDetail)
async def unblock_customer(
    user_id: uuid.UUID,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.customers_manage)),
):
    user = await _customer(session, user_id)
    if user.status != UserStatus.blocked:
        raise ConflictError("Аккаунт не заблокирован", code="not_blocked")
    user.status, user.blocked_reason = UserStatus.active, None
    await record(session, actor, "customer.unblock", entity_type="user", entity_id=user.id)
    await session.commit()
    return await get_customer(user_id, session, actor)


@customers_router.post(
    "/{user_id}/anonymize",
    status_code=status.HTTP_200_OK,
    summary="Удалить/обезличить персональные данные покупателя (необратимо)",
)
async def anonymize_customer(
    user_id: uuid.UUID,
    body: AnonymizeIn,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.customers_manage, P.compliance_manage)),
) -> dict:
    user = await _customer(session, user_id)
    await compliance.anonymize_user(session, user, actor, include_orders=body.include_orders)
    await session.commit()
    return {"ok": True}


@customers_router.get("/{user_id}/export", summary="Выгрузка ПДн покупателя (ответ на запрос субъекта)")
async def export_customer(
    user_id: uuid.UUID,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.customers_pii_read, P.compliance_manage)),
) -> dict:
    user = await _customer(session, user_id)
    data = await compliance.export_user_data(session, user)
    await record(session, actor, "customer.export", entity_type="user", entity_id=user.id, category="data_access")
    await session.commit()
    return data


# ── Personal data requests ───────────────────────────────────────────────────


class DsrOut(CamelModel):
    id: uuid.UUID
    user_id: uuid.UUID | None
    contact_email: str
    type: str
    status: str
    details: str
    due_at: datetime
    resolution: str | None
    created_at: datetime
    completed_at: datetime | None


class DsrUpdate(CamelModel):
    status: Literal["in_progress", "completed", "rejected"]
    resolution: str | None = Field(None, max_length=2000)


@privacy_router.get("", response_model=Page[DsrOut], summary="Запросы субъектов персональных данных")
async def list_requests(
    status_: Annotated[str | None, Query(alias="status")] = None,
    overdue: bool = False,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=200)] = 50,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.customers_manage)),
):
    stmt = select(DataSubjectRequest)
    if status_:
        stmt = stmt.where(DataSubjectRequest.status == status_)
    if overdue:
        stmt = stmt.where(
            DataSubjectRequest.due_at < func.now(),
            DataSubjectRequest.status.in_([DataRequestStatus.received, DataRequestStatus.in_progress]),
        )
    items, total = await paginate(session, stmt.order_by(DataSubjectRequest.due_at), page, page_size)
    pii = actor.can(P.customers_pii_read)
    out = []
    for r in items:
        dto = DsrOut.model_validate(r)
        if not pii:
            dto.contact_email = mask_email(dto.contact_email)
        out.append(dto)
    return Page(items=out, page=page, page_size=page_size, total=total)


@privacy_router.patch("/{request_id}", response_model=DsrOut)
async def update_request(
    request_id: uuid.UUID,
    body: DsrUpdate,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.customers_manage)),
):
    dsr = await session.get(DataSubjectRequest, request_id)
    if dsr is None:
        raise NotFoundError("Запрос не найден")
    if body.status in ("completed", "rejected") and not body.resolution:
        raise ValidationFailed("Опишите результат обработки", field_errors={"resolution": ["required"]})
    await compliance.mark_request(session, dsr, DataRequestStatus(body.status), actor, body.resolution)
    await session.commit()
    return DsrOut.model_validate(dsr)


# ── Staff & roles ────────────────────────────────────────────────────────────


class RoleOut(CamelModel):
    id: uuid.UUID
    code: str
    name: str
    description: str
    permissions: list[str]


class StaffOut(CamelModel):
    id: uuid.UUID
    email: str
    first_name: str
    last_name: str
    status: str
    roles: list[str]
    last_login_at: datetime | None
    created_at: datetime


class StaffCreate(CamelModel):
    email: EmailStr
    password: str
    first_name: str = Field("", max_length=60)
    last_name: str = Field("", max_length=60)
    roles: list[str] = Field(min_length=1)

    _password = field_validator("password")(validate_password)


class StaffUpdate(CamelModel):
    first_name: str | None = Field(None, max_length=60)
    last_name: str | None = Field(None, max_length=60)
    roles: list[str] | None = Field(None, min_length=1)
    status: Literal["active", "blocked"] | None = None


def _staff_out(user: User) -> StaffOut:
    return StaffOut(
        id=user.id,
        email=user.email,
        first_name=user.first_name,
        last_name=user.last_name,
        status=user.status,
        roles=sorted(r.code for r in user.roles),
        last_login_at=user.last_login_at,
        created_at=user.created_at,
    )


def _check_role_grant(actor: Actor, target: User | None, role_codes: set[str], current: set[str]) -> None:
    """Privilege-escalation guard:
    * nobody changes their own roles;
    * only super_admin grants/revokes admin or super_admin;
    * otherwise a role may be granted only if all its permissions are held by the actor (checked by caller)."""
    if target is not None and target.id == actor.user_id:
        raise ForbiddenError("Нельзя изменять собственные роли", code="self_privilege_change")
    touched = role_codes ^ current if target is not None else role_codes
    if touched & PRIVILEGED_ROLES and "super_admin" not in actor.role_codes:
        raise ForbiddenError("Только super_admin назначает роли admin/super_admin", code="privileged_role")


async def _roles(session: AsyncSession, codes: list[str], actor: Actor) -> list[Role]:
    roles = (await session.scalars(select(Role).where(Role.code.in_(codes)))).all()
    if len(roles) != len(set(codes)):
        raise ValidationFailed("Неизвестная роль", field_errors={"roles": ["not_found"]})
    for role in roles:
        missing = {p.code for p in role.permissions} - actor.permissions
        if missing:
            raise ForbiddenError(
                f"Нельзя выдать роль {role.code}: у вас нет части её прав",
                code="role_exceeds_actor",
                details={"missing": sorted(missing)},
            )
    return list(roles)


@staff_router.get("/roles", response_model=list[RoleOut])
async def list_roles(session: AsyncSession = Depends(get_session), _: Actor = Depends(require(P.staff_read))):
    roles = (await session.scalars(select(Role).order_by(Role.code))).all()
    return [
        RoleOut(
            id=r.id,
            code=r.code,
            name=r.name,
            description=r.description,
            permissions=sorted(p.code for p in r.permissions),
        )
        for r in roles
    ]


@staff_router.get("/staff", response_model=list[StaffOut])
async def list_staff(session: AsyncSession = Depends(get_session), _: Actor = Depends(require(P.staff_read))):
    users = (await session.scalars(select(User).where(User.is_staff.is_(True)).order_by(User.created_at))).all()
    return [_staff_out(u) for u in users]


@staff_router.post("/staff", response_model=StaffOut, status_code=status.HTTP_201_CREATED)
async def create_staff(
    body: StaffCreate, session: AsyncSession = Depends(get_session), actor: Actor = Depends(require(P.staff_manage))
):
    _check_role_grant(actor, None, set(body.roles), set())
    roles = await _roles(session, body.roles, actor)
    if await find_user_by_email(session, str(body.email)):
        raise ConflictError("Пользователь с таким email уже существует", code="email_taken")
    user = User(
        email=str(body.email),
        password_hash=hash_password(body.password),
        first_name=body.first_name,
        last_name=body.last_name,
        is_staff=True,
        status=UserStatus.active,
        roles=roles,
    )
    session.add(user)
    await session.flush()
    for role in roles:
        await session.execute(
            UserRole.__table__.update()
            .where(UserRole.user_id == user.id, UserRole.role_id == role.id)
            .values(granted_by=actor.user_id)
        )
    await record(
        session,
        actor,
        "staff.create",
        entity_type="user",
        entity_id=user.id,
        category="security",
        changes={"email": user.email, "roles": body.roles},
    )
    await session.commit()
    return _staff_out(user)


@staff_router.patch("/staff/{user_id}", response_model=StaffOut)
async def update_staff(
    user_id: uuid.UUID,
    body: StaffUpdate,
    session: AsyncSession = Depends(get_session),
    actor: Actor = Depends(require(P.staff_manage)),
):
    user = await session.get(User, user_id)
    if user is None or not user.is_staff:
        raise NotFoundError("Сотрудник не найден")
    current = {r.code for r in user.roles}
    changes: dict = {}
    if body.roles is not None and set(body.roles) != current:
        _check_role_grant(actor, user, set(body.roles), current)
        user.roles = await _roles(session, body.roles, actor)
        changes["roles"] = {"from": sorted(current), "to": sorted(body.roles)}
        await revoke_all_sessions(session, user.id, "roles_changed")
    if body.status is not None and body.status != user.status:
        if user.id == actor.user_id:
            raise ForbiddenError("Нельзя заблокировать самого себя", code="self_block")
        if current & PRIVILEGED_ROLES and "super_admin" not in actor.role_codes:
            raise ForbiddenError("Только super_admin управляет администраторами", code="privileged_role")
        changes["status"] = {"from": user.status, "to": body.status}
        user.status = body.status
        if body.status == UserStatus.blocked:
            await revoke_all_sessions(session, user.id, "blocked")
    for field in ("first_name", "last_name"):
        if getattr(body, field) is not None:
            setattr(user, field, getattr(body, field))
    await record(
        session, actor, "staff.update", entity_type="user", entity_id=user.id, category="security", changes=changes
    )
    await session.commit()
    return _staff_out(user)


@staff_router.delete(
    "/staff/{user_id}/sessions", status_code=status.HTTP_204_NO_CONTENT, summary="Завершить все сессии сотрудника"
)
async def revoke_staff_sessions(
    user_id: uuid.UUID, session: AsyncSession = Depends(get_session), actor: Actor = Depends(require(P.staff_manage))
):
    await revoke_all_sessions(session, user_id, "admin_revoked")
    await record(session, actor, "staff.sessions_revoked", entity_type="user", entity_id=user_id, category="security")
    await session.commit()


_ = (delete, Literal)
