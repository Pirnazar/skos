from __future__ import annotations

from fastapi import APIRouter, Depends, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.context import StoreContext, store_context
from app.core.errors import NotImplementedYet
from app.core.rate_limit import RateLimit, enforce, rate_limit_identity
from app.core.schemas import OkResponse
from app.db.session import get_session
from app.modules.admin.audit import Actor, record
from app.modules.auth import service
from app.modules.auth.deps import AdminContext, AuthContext, client_info, current_admin, current_customer
from app.modules.auth.schemas import (
    AdminLoginResponse,
    EmailVerifyRequest,
    LoginRequest,
    PasswordChangeRequest,
    PasswordForgotRequest,
    PasswordResetRequest,
    PhoneOtpRequest,
    RefreshRequest,
    RegisterRequest,
    TokenResponse,
)
from app.modules.users.models import SessionAudience

customer_router = APIRouter(prefix="/auth", tags=["customer: auth"])
admin_router = APIRouter(prefix="/auth", tags=["admin: auth"])


def _tokens(issued: service.IssuedTokens) -> TokenResponse:
    return TokenResponse(
        access_token=issued.access_token,
        refresh_token=issued.refresh_token,
        expires_in=issued.expires_in,
        refresh_expires_in=issued.refresh_expires_in,
    )


async def _login_limit(request: Request, email: str) -> None:
    # Per IP and per account, to slow down both credential stuffing and targeted brute force.
    identity = rate_limit_identity(request)
    if identity is not None:
        await enforce(f"login_ip:{identity}", 20, 60)
    await enforce(f"login_account:{email.lower()}", 10, 300)


# ── Customer ─────────────────────────────────────────────────────────────────


@customer_router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
async def register(
    body: RegisterRequest,
    request: Request,
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("register", 5, 600)),
):
    _, issued = await service.register_customer(
        session,
        email=str(body.email),
        password=body.password,
        first_name=body.first_name,
        last_name=body.last_name,
        phone=body.phone,
        consent_marketing=body.consent_marketing,
        locale=body.locale,
        client=client_info(request),
    )
    return _tokens(issued)


@customer_router.post("/login", response_model=TokenResponse)
async def login(body: LoginRequest, request: Request, session: AsyncSession = Depends(get_session)):
    await _login_limit(request, str(body.email))
    return _tokens(await service.login_customer(session, str(body.email), body.password, client_info(request)))


@customer_router.post("/refresh", response_model=TokenResponse, summary="Ротация refresh token")
async def refresh(
    body: RefreshRequest,
    request: Request,
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("refresh", 30, 60)),
):
    return _tokens(
        await service.refresh_tokens(session, body.refresh_token, SessionAudience.customer, client_info(request))
    )


@customer_router.post("/logout", response_model=OkResponse)
async def logout(auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)):
    await service.logout(session, auth.family_id)
    return OkResponse()


@customer_router.post("/logout-all", response_model=OkResponse, summary="Выйти на всех устройствах")
async def logout_all(auth: AuthContext = Depends(current_customer), session: AsyncSession = Depends(get_session)):
    await service.revoke_all_sessions(session, auth.user.id, "logout_all")
    await session.commit()
    return OkResponse()


@customer_router.post("/password/forgot", response_model=OkResponse, status_code=status.HTTP_202_ACCEPTED)
async def password_forgot(
    body: PasswordForgotRequest,
    ctx: StoreContext = Depends(store_context),
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("password_forgot", 5, 600)),
):
    await service.request_password_reset(session, str(body.email), ctx.locale)
    return OkResponse()


@customer_router.post("/password/reset", response_model=OkResponse)
async def password_reset(
    body: PasswordResetRequest,
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("password_reset", 10, 600)),
):
    await service.reset_password(session, body.token, body.new_password)
    return OkResponse()


@customer_router.post("/password/change", response_model=OkResponse)
async def password_change(
    body: PasswordChangeRequest,
    auth: AuthContext = Depends(current_customer),
    session: AsyncSession = Depends(get_session),
):
    await service.change_password(session, auth.user, body.current_password, body.new_password, auth.family_id)
    return OkResponse()


@customer_router.post("/email/verify", response_model=OkResponse)
async def email_verify(
    body: EmailVerifyRequest,
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("verify", 20, 600)),
):
    await service.verify_email(session, body.token)
    return OkResponse()


@customer_router.post("/email/resend", response_model=OkResponse, status_code=status.HTTP_202_ACCEPTED)
async def email_resend(
    ctx: StoreContext = Depends(store_context),
    auth: AuthContext = Depends(current_customer),
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("verify_resend", 3, 600)),
):
    await service.resend_verification(session, auth.user, ctx.locale)
    return OkResponse()


@customer_router.post(
    "/phone/otp",
    response_model=OkResponse,
    responses={501: {"description": "SMS-провайдер не подключён"}},
    summary="Вход по SMS (требует подключения SMS-провайдера)",
)
async def phone_otp(body: PhoneOtpRequest) -> OkResponse:
    from app.integrations.sms import get_sms_provider

    provider = get_sms_provider()
    if not provider.is_configured():
        raise NotImplementedYet("Вход по SMS пока недоступен: SMS-провайдер не подключён", code="sms_not_configured")
    raise NotImplementedYet()  # pragma: no cover - enabled together with a concrete provider


# ── Admin ────────────────────────────────────────────────────────────────────


def _admin_actor(request: Request, user) -> Actor:  # type: ignore[no-untyped-def]
    info = client_info(request)
    return Actor(user_id=user.id, email=user.email, ip=info.ip, user_agent=info.user_agent)


@admin_router.post("/login", response_model=AdminLoginResponse)
async def admin_login(body: LoginRequest, request: Request, session: AsyncSession = Depends(get_session)):
    await _login_limit(request, f"admin:{body.email}")
    try:
        result = await service.admin_login(session, str(body.email), body.password, client_info(request))
    except Exception:
        info = client_info(request)
        from app.modules.admin.audit import record_standalone

        await record_standalone(
            Actor(user_id=None, email=str(body.email), ip=info.ip, user_agent=info.user_agent),
            "admin.login_failed",
            category="auth",
            result="failed",
        )
        raise
    await record(session, _admin_actor(request, result["user"]), "admin.login", category="auth")
    await session.commit()
    return AdminLoginResponse(status="authenticated", tokens=_tokens(result["tokens"]))


@admin_router.post("/refresh", response_model=TokenResponse)
async def admin_refresh(
    body: RefreshRequest,
    request: Request,
    session: AsyncSession = Depends(get_session),
    _: None = Depends(RateLimit("refresh", 30, 60)),
):
    return _tokens(
        await service.refresh_tokens(session, body.refresh_token, SessionAudience.admin, client_info(request))
    )


@admin_router.post("/logout", response_model=OkResponse)
async def admin_logout(admin: AdminContext = Depends(current_admin), session: AsyncSession = Depends(get_session)):
    await record(session, admin.actor, "admin.logout", category="auth")
    await service.logout(session, admin.family_id)
    return OkResponse()
