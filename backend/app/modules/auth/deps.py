"""Authentication & authorization dependencies.

* Customer and admin tokens use different JWT audiences — a customer token is rejected by every admin route.
* The session family referenced by the token must still be active (logout / block takes effect immediately).
* Admin permissions are resolved from roles on every request and checked per endpoint.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass

from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ForbiddenError, UnauthorizedError
from app.core.rate_limit import end_user_ip
from app.core.security import decode_access_token
from app.db.session import get_session
from app.modules.admin.audit import Actor, record_standalone
from app.modules.auth.service import ClientInfo
from app.modules.users.models import SessionAudience, User, UserSession


@dataclass
class AuthContext:
    user: User
    family_id: uuid.UUID


def client_info(request: Request) -> ClientInfo:
    return ClientInfo(ip=end_user_ip(request) if request.client else None, user_agent=request.headers.get("user-agent"))


def _bearer(request: Request) -> str | None:
    header = request.headers.get("authorization", "")
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token:
        return None
    return token.strip()


async def _resolve(session: AsyncSession, token: str, audience: SessionAudience) -> tuple[User, uuid.UUID, dict]:
    claims = decode_access_token(token, audience.value)
    try:
        user_id, family_id = uuid.UUID(claims["sub"]), uuid.UUID(claims["sid"])
    except (KeyError, ValueError) as exc:
        raise UnauthorizedError("Недействительный токен", code="invalid_token") from exc
    active = await session.scalar(
        select(UserSession.id)
        .where(
            UserSession.family_id == family_id,
            UserSession.user_id == user_id,
            UserSession.audience == audience,
            UserSession.revoked_at.is_(None),
        )
        .limit(1)
    )
    if active is None:
        raise UnauthorizedError("Сессия завершена", code="session_revoked")
    user = await session.get(User, user_id)
    if user is None or not user.is_active:
        raise UnauthorizedError("Аккаунт недоступен", code="account_inactive")
    return user, family_id, claims


async def optional_customer(request: Request, session: AsyncSession = Depends(get_session)) -> AuthContext | None:
    token = _bearer(request)
    if not token:
        return None
    user, family_id, _ = await _resolve(session, token, SessionAudience.customer)
    return AuthContext(user=user, family_id=family_id)


async def current_customer(ctx: AuthContext | None = Depends(optional_customer)) -> AuthContext:
    if ctx is None:
        raise UnauthorizedError()
    return ctx


@dataclass
class AdminContext:
    user: User
    family_id: uuid.UUID
    actor: Actor


async def current_admin(request: Request, session: AsyncSession = Depends(get_session)) -> AdminContext:
    token = _bearer(request)
    if not token:
        raise UnauthorizedError()
    user, family_id, _ = await _resolve(session, token, SessionAudience.admin)
    if not user.is_staff:
        raise ForbiddenError()
    permissions = frozenset(p.code for role in user.roles for p in role.permissions)
    actor = Actor(
        user_id=user.id,
        email=user.email,
        permissions=permissions,
        role_codes=frozenset(r.code for r in user.roles),
        ip=end_user_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    return AdminContext(user=user, family_id=family_id, actor=actor)


def require(*permissions: str):
    """``Depends(require(P.orders_write))`` — 403 + audit record if any permission is missing."""

    async def dependency(request: Request, admin: AdminContext = Depends(current_admin)) -> Actor:
        missing = [p for p in permissions if p not in admin.actor.permissions]
        if missing:
            await record_standalone(
                admin.actor,
                "access.denied",
                category="security",
                result="denied",
                changes={"path": request.url.path, "method": request.method, "missing": missing},
            )
            raise ForbiddenError("Недостаточно прав", details={"missing": missing})
        return admin.actor

    return dependency
