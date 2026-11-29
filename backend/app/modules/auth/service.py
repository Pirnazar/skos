"""Authentication: registration, login with lockout, refresh-token rotation with reuse detection,
logout, e-mail verification, password reset, admin login."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import security
from app.core.config import get_settings
from app.core.errors import ConflictError, ForbiddenError, UnauthorizedError, ValidationFailed
from app.core.markets import normalize_any_phone
from app.modules.compliance.consents import record_consent
from app.modules.compliance.models import ConsentType
from app.modules.notifications.service import enqueue_email
from app.modules.users.models import (
    ActionTokenPurpose,
    CustomerProfile,
    SessionAudience,
    User,
    UserActionToken,
    UserSession,
    UserStatus,
)

MAX_FAILED_LOGINS = 5
LOCKOUT_MINUTES = 15
REFRESH_REUSE_GRACE_SECONDS = 10
VERIFY_EMAIL_TTL_HOURS = 48
RESET_PASSWORD_TTL_MINUTES = 60


@dataclass
class ClientInfo:
    ip: str | None
    user_agent: str | None


@dataclass
class IssuedTokens:
    access_token: str
    refresh_token: str
    expires_in: int
    refresh_expires_in: int


def _now() -> datetime:
    return datetime.now(UTC)


async def find_user_by_email(session: AsyncSession, email: str) -> User | None:
    return await session.scalar(select(User).where(func.lower(User.email) == email.strip().lower()))


# ── Sessions ─────────────────────────────────────────────────────────────────


def _ttls(audience: SessionAudience) -> tuple[timedelta, timedelta]:
    s = get_settings()
    if audience == SessionAudience.admin:
        return timedelta(minutes=s.admin_access_token_ttl_minutes), timedelta(hours=s.admin_refresh_token_ttl_hours)
    return timedelta(minutes=s.access_token_ttl_minutes), timedelta(days=s.refresh_token_ttl_days)


async def issue_tokens(
    session: AsyncSession,
    user: User,
    audience: SessionAudience,
    client: ClientInfo,
    *,
    family_id: uuid.UUID | None = None,
) -> IssuedTokens:
    access_ttl, refresh_ttl = _ttls(audience)
    family_id = family_id or uuid.uuid4()
    refresh_token = security.generate_token(48)
    session.add(
        UserSession(
            family_id=family_id,
            user_id=user.id,
            audience=audience,
            refresh_token_hash=security.hash_token(refresh_token),
            expires_at=_now() + refresh_ttl,
            ip_address=client.ip,
            user_agent=(client.user_agent or "")[:300] or None,
        )
    )
    access = security.create_access_token(
        user_id=user.id, session_id=family_id, audience=audience.value, ttl=access_ttl
    )
    return IssuedTokens(access, refresh_token, int(access_ttl.total_seconds()), int(refresh_ttl.total_seconds()))


async def revoke_family(session: AsyncSession, family_id: uuid.UUID, reason: str) -> None:
    await session.execute(
        update(UserSession)
        .where(UserSession.family_id == family_id, UserSession.revoked_at.is_(None))
        .values(revoked_at=_now(), revoke_reason=reason)
    )


async def revoke_all_sessions(session: AsyncSession, user_id: uuid.UUID, reason: str) -> None:
    await session.execute(
        update(UserSession)
        .where(UserSession.user_id == user_id, UserSession.revoked_at.is_(None))
        .values(revoked_at=_now(), revoke_reason=reason)
    )


async def refresh_tokens(
    session: AsyncSession, refresh_token: str, audience: SessionAudience, client: ClientInfo
) -> IssuedTokens:
    current = await session.scalar(
        select(UserSession)
        .where(UserSession.refresh_token_hash == security.hash_token(refresh_token))
        .with_for_update()
    )
    if current is None or current.audience != audience:
        raise UnauthorizedError("Недействительный refresh token", code="invalid_refresh_token")
    if current.revoked_at is not None:
        raise UnauthorizedError("Сессия завершена", code="session_revoked")
    if current.rotated_at is not None:
        if (_now() - current.rotated_at).total_seconds() <= REFRESH_REUSE_GRACE_SECONDS:
            # Parallel refresh from two tabs — reject without killing the session.
            raise UnauthorizedError("Токен уже обновлён", code="refresh_conflict")
        # Reuse of a rotated token = likely theft: revoke the whole session family.
        await revoke_family(session, current.family_id, "refresh_token_reuse")
        await session.commit()
        raise UnauthorizedError("Обнаружено повторное использование токена", code="refresh_token_reused")
    if current.expires_at <= _now():
        raise UnauthorizedError("Сессия истекла", code="session_expired")

    user = await session.get(User, current.user_id)
    if user is None or not user.is_active:
        raise UnauthorizedError("Аккаунт недоступен", code="account_inactive")

    current.rotated_at = _now()
    current.last_used_at = _now()
    tokens = await issue_tokens(session, user, audience, client, family_id=current.family_id)
    await session.commit()
    return tokens


# ── Customer flows ───────────────────────────────────────────────────────────


async def register_customer(
    session: AsyncSession,
    *,
    email: str,
    password: str,
    first_name: str,
    last_name: str,
    phone: str | None,
    consent_marketing: bool,
    locale: str,
    client: ClientInfo,
) -> tuple[User, IssuedTokens]:
    if await find_user_by_email(session, email):
        raise ConflictError("Пользователь с таким email уже зарегистрирован", code="email_taken")
    normalized_phone = None
    if phone:
        normalized_phone = normalize_any_phone(phone)
        if not normalized_phone:
            raise ValidationFailed("Некорректный телефон", field_errors={"phone": ["phone"]})
    user = User(
        email=email.strip(),
        password_hash=security.hash_password(password),
        first_name=first_name.strip(),
        last_name=last_name.strip(),
        phone=normalized_phone,
        status=UserStatus.active,
    )
    session.add(user)
    await session.flush()
    session.add(CustomerProfile(user_id=user.id, preferred_locale=locale if locale in ("ru", "tk") else "ru"))
    await record_consent(
        session,
        consent_type=ConsentType.personal_data,
        granted=True,
        subject=user.email,
        source="registration",
        user_id=user.id,
        ip=client.ip,
        user_agent=client.user_agent,
    )
    if consent_marketing:
        await record_consent(
            session,
            consent_type=ConsentType.marketing_email,
            granted=True,
            subject=user.email,
            source="registration",
            user_id=user.id,
            ip=client.ip,
            user_agent=client.user_agent,
        )
    await _send_verification(session, user, locale)
    tokens = await issue_tokens(session, user, SessionAudience.customer, client)
    user.last_login_at = _now()
    await session.commit()
    return user, tokens


async def _create_action_token(session: AsyncSession, user: User, purpose: ActionTokenPurpose, ttl: timedelta) -> str:
    token = security.generate_token(32)
    session.add(
        UserActionToken(
            user_id=user.id, purpose=purpose, token_hash=security.hash_token(token), expires_at=_now() + ttl
        )
    )
    return token


async def _send_verification(session: AsyncSession, user: User, locale: str) -> None:
    token = await _create_action_token(
        session, user, ActionTokenPurpose.verify_email, timedelta(hours=VERIFY_EMAIL_TTL_HOURS)
    )
    link = f"{get_settings().public_site_url}/{locale}/account/verify-email?token={token}"
    enqueue_email(
        session,
        to=user.email,
        template="verify_email",
        locale=locale,
        params={"link": link, "hours": VERIFY_EMAIL_TTL_HOURS},
        user_id=user.id,
    )


async def resend_verification(session: AsyncSession, user: User, locale: str) -> None:
    if user.email_verified_at:
        return
    await _send_verification(session, user, locale)
    await session.commit()


async def _consume_action_token(session: AsyncSession, token: str, purpose: ActionTokenPurpose) -> User:
    row = await session.scalar(
        select(UserActionToken)
        .where(UserActionToken.token_hash == security.hash_token(token), UserActionToken.purpose == purpose)
        .with_for_update()
    )
    if row is None or row.used_at is not None or row.expires_at <= _now():
        raise ValidationFailed("Ссылка недействительна или устарела", code="invalid_token")
    row.used_at = _now()
    user = await session.get(User, row.user_id)
    if user is None or user.status == UserStatus.deleted:
        raise ValidationFailed("Ссылка недействительна или устарела", code="invalid_token")
    return user


async def verify_email(session: AsyncSession, token: str) -> None:
    user = await _consume_action_token(session, token, ActionTokenPurpose.verify_email)
    user.email_verified_at = user.email_verified_at or _now()
    await session.commit()


async def request_password_reset(session: AsyncSession, email: str, locale: str) -> None:
    """Always succeeds from the caller's perspective — no user enumeration."""
    user = await find_user_by_email(session, email)
    if user is None or not user.is_active or user.is_staff:
        return
    token = await _create_action_token(
        session, user, ActionTokenPurpose.reset_password, timedelta(minutes=RESET_PASSWORD_TTL_MINUTES)
    )
    link = f"{get_settings().public_site_url}/{locale}/account/reset-password?token={token}"
    enqueue_email(
        session,
        to=user.email,
        template="password_reset",
        locale=locale,
        params={"link": link, "minutes": RESET_PASSWORD_TTL_MINUTES},
        user_id=user.id,
    )
    await session.commit()


async def reset_password(session: AsyncSession, token: str, new_password: str) -> None:
    user = await _consume_action_token(session, token, ActionTokenPurpose.reset_password)
    user.password_hash = security.hash_password(new_password)
    user.failed_login_count = 0
    user.locked_until = None
    await revoke_all_sessions(session, user.id, "password_reset")
    await session.commit()


async def change_password(session: AsyncSession, user: User, current: str, new: str, keep_family: uuid.UUID) -> None:
    if not security.verify_password(current, user.password_hash):
        raise ValidationFailed("Неверный текущий пароль", field_errors={"currentPassword": ["invalid"]})
    user.password_hash = security.hash_password(new)
    # Sign out every other device, keep the current session.
    await session.execute(
        update(UserSession)
        .where(UserSession.user_id == user.id, UserSession.family_id != keep_family, UserSession.revoked_at.is_(None))
        .values(revoked_at=_now(), revoke_reason="password_changed")
    )
    await session.commit()


async def authenticate(session: AsyncSession, email: str, password: str, *, staff: bool) -> User:
    user = await find_user_by_email(session, email)
    invalid = UnauthorizedError("Неверный email или пароль", code="invalid_credentials")
    if user is None:
        security.verify_password(password, None)  # equalize timing
        raise invalid
    if user.locked_until and user.locked_until > _now():
        raise UnauthorizedError("Слишком много неудачных попыток. Попробуйте позже", code="account_locked")
    if not security.verify_password(password, user.password_hash):
        user.failed_login_count += 1
        if user.failed_login_count >= MAX_FAILED_LOGINS:
            user.locked_until = _now() + timedelta(minutes=LOCKOUT_MINUTES)
            user.failed_login_count = 0
        await session.commit()
        raise invalid
    if user.status == UserStatus.blocked:
        raise ForbiddenError("Аккаунт заблокирован", code="account_blocked")
    if user.status != UserStatus.active:
        raise invalid
    if staff and not (user.is_staff and user.roles):
        raise invalid
    if not staff and user.is_staff:
        # Staff accounts authenticate only through the admin login (separate audience).
        raise invalid
    user.failed_login_count = 0
    if user.password_hash and security.password_needs_rehash(user.password_hash):
        user.password_hash = security.hash_password(password)
    return user


async def login_customer(session: AsyncSession, email: str, password: str, client: ClientInfo) -> IssuedTokens:
    user = await authenticate(session, email, password, staff=False)
    user.last_login_at = _now()
    tokens = await issue_tokens(session, user, SessionAudience.customer, client)
    await session.commit()
    return tokens


async def logout(session: AsyncSession, family_id: uuid.UUID) -> None:
    await revoke_family(session, family_id, "logout")
    await session.commit()


# ── Admin flows ──────────────────────────────────────────────────────────────


async def admin_login(session: AsyncSession, email: str, password: str, client: ClientInfo) -> dict:
    user = await authenticate(session, email, password, staff=True)
    user.last_login_at = _now()
    tokens = await issue_tokens(session, user, SessionAudience.admin, client)
    await session.commit()
    return {"status": "authenticated", "tokens": tokens, "user": user}
