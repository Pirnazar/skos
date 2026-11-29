from __future__ import annotations

import uuid
from datetime import date, datetime
from enum import StrEnum

from sqlalchemy import Boolean, Date, ForeignKey, Index, Integer, String, Text, func, text
from sqlalchemy.dialects.postgresql import INET, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, Timestamps, UUIDPk, utcnow
from app.db.types import enum_check, enum_column


class UserStatus(StrEnum):
    active = "active"
    blocked = "blocked"
    deleted = "deleted"


class SessionAudience(StrEnum):
    customer = "customer"
    admin = "admin"


class ActionTokenPurpose(StrEnum):
    verify_email = "verify_email"
    reset_password = "reset_password"


class User(UUIDPk, Timestamps, Base):
    __tablename__ = "users"
    __table_args__ = (
        Index("uq_users_email_lower", func.lower(text("email")), unique=True),
        Index("ix_users_phone", "phone"),
        enum_check("status", UserStatus),
    )

    email: Mapped[str] = mapped_column(String(254))
    email_verified_at: Mapped[datetime | None]
    password_hash: Mapped[str | None] = mapped_column(String(255))
    phone: Mapped[str | None] = mapped_column(String(20))
    phone_verified_at: Mapped[datetime | None]
    first_name: Mapped[str] = mapped_column(String(60), default="", server_default="")
    last_name: Mapped[str] = mapped_column(String(60), default="", server_default="")
    is_staff: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    status: Mapped[str] = enum_column(UserStatus, default=UserStatus.active)
    blocked_reason: Mapped[str | None] = mapped_column(String(500))
    # TOTP secret, encrypted with DATA_ENCRYPTION_KEY (Fernet).
    mfa_secret_encrypted: Mapped[str | None] = mapped_column(Text)
    mfa_enabled: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    last_login_at: Mapped[datetime | None]
    failed_login_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    locked_until: Mapped[datetime | None]
    # 152-ФЗ: processing of the subject's data is restricted (blocking) at their request.
    pd_processing_restricted: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    anonymized_at: Mapped[datetime | None]

    profile: Mapped[CustomerProfile | None] = relationship(back_populates="user", uselist=False, lazy="selectin")
    roles: Mapped[list[Role]] = relationship(secondary="user_roles", lazy="selectin")

    @property
    def full_name(self) -> str:
        return f"{self.first_name} {self.last_name}".strip()

    @property
    def is_active(self) -> bool:
        return self.status == UserStatus.active


class CustomerProfile(Timestamps, Base):
    __tablename__ = "customer_profiles"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    preferred_locale: Mapped[str] = mapped_column(String(5), default="ru", server_default="ru")
    preferred_market: Mapped[str] = mapped_column(String(2), default="RU", server_default="RU")
    birth_date: Mapped[date | None] = mapped_column(Date)

    user: Mapped[User] = relationship(back_populates="profile")


class Address(UUIDPk, Timestamps, Base):
    __tablename__ = "addresses"
    __table_args__ = (
        Index("ix_addresses_user_id", "user_id"),
        Index("uq_addresses_one_default", "user_id", unique=True, postgresql_where=text("is_default")),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    label: Mapped[str] = mapped_column(String(60), default="", server_default="")
    recipient_name: Mapped[str] = mapped_column(String(120), default="", server_default="")
    phone: Mapped[str] = mapped_column(String(20), default="", server_default="")
    country: Mapped[str] = mapped_column(String(2))
    region: Mapped[str] = mapped_column(String(32))
    city: Mapped[str] = mapped_column(String(120))
    address_line: Mapped[str] = mapped_column(String(250))
    postal_code: Mapped[str] = mapped_column(String(12), default="", server_default="")
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")


class Role(UUIDPk, Base):
    __tablename__ = "roles"

    code: Mapped[str] = mapped_column(String(50), unique=True)
    name: Mapped[str] = mapped_column(String(100))
    description: Mapped[str] = mapped_column(String(500), default="", server_default="")
    is_system: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")

    permissions: Mapped[list[Permission]] = relationship(secondary="role_permissions", lazy="selectin")


class Permission(UUIDPk, Base):
    __tablename__ = "permissions"

    code: Mapped[str] = mapped_column(String(80), unique=True)
    description: Mapped[str] = mapped_column(String(300), default="", server_default="")


class RolePermission(Base):
    __tablename__ = "role_permissions"

    role_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("roles.id", ondelete="CASCADE"), primary_key=True)
    permission_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("permissions.id", ondelete="CASCADE"), primary_key=True)


class UserRole(Base):
    __tablename__ = "user_roles"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    role_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("roles.id", ondelete="CASCADE"), primary_key=True)
    granted_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    granted_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)


class UserSession(UUIDPk, Base):
    """One row per issued refresh token. Rotation creates a new row in the same family;
    presenting an already-rotated token revokes the whole family (refresh token reuse detection)."""

    __tablename__ = "user_sessions"
    __table_args__ = (
        Index("ix_user_sessions_family_id", "family_id"),
        Index("ix_user_sessions_user_id", "user_id"),
        enum_check("audience", SessionAudience),
    )

    family_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    audience: Mapped[str] = enum_column(SessionAudience)
    refresh_token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)
    last_used_at: Mapped[datetime | None]
    rotated_at: Mapped[datetime | None]
    revoked_at: Mapped[datetime | None]
    revoke_reason: Mapped[str | None] = mapped_column(String(64))
    ip_address: Mapped[str | None] = mapped_column(INET)
    user_agent: Mapped[str | None] = mapped_column(String(300))


class UserActionToken(UUIDPk, Base):
    __tablename__ = "user_action_tokens"
    __table_args__ = (enum_check("purpose", ActionTokenPurpose),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    purpose: Mapped[str] = enum_column(ActionTokenPurpose)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime]
    used_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)


class Favorite(Base):
    __tablename__ = "favorites"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)
