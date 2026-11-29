from __future__ import annotations

import re

from pydantic import EmailStr, Field, field_validator

from app.core.schemas import CamelModel

_PASSWORD_LETTER = re.compile(r"[A-Za-zА-Яа-яЁё]")
_PASSWORD_DIGIT = re.compile(r"\d")


def validate_password(value: str) -> str:
    if len(value) < 8:
        raise ValueError("passwordTooShort")
    if len(value) > 128:
        raise ValueError("passwordTooLong")
    if not _PASSWORD_LETTER.search(value) or not _PASSWORD_DIGIT.search(value):
        raise ValueError("passwordTooWeak")
    return value


class RegisterRequest(CamelModel):
    email: EmailStr
    password: str
    first_name: str = Field("", max_length=60)
    last_name: str = Field("", max_length=60)
    phone: str | None = Field(None, max_length=20)
    consent_personal_data: bool = Field(description="Согласие на обработку ПДн — обязательно")
    consent_marketing: bool = Field(False, description="Маркетинговые рассылки — по умолчанию выключено")
    locale: str = "ru"

    _password = field_validator("password")(validate_password)

    @field_validator("consent_personal_data")
    @classmethod
    def _consent_required(cls, value: bool) -> bool:
        if not value:
            raise ValueError("consentPersonalData")
        return value

    model_config = {
        "json_schema_extra": {
            "examples": [
                {
                    "email": "ivan@example.com",
                    "password": "Str0ngPassw0rd",
                    "firstName": "Иван",
                    "lastName": "Петров",
                    "consentPersonalData": True,
                    "consentMarketing": False,
                }
            ]
        }
    }


class LoginRequest(CamelModel):
    email: EmailStr
    password: str = Field(max_length=128)


class RefreshRequest(CamelModel):
    refresh_token: str = Field(max_length=200)


class TokenResponse(CamelModel):
    access_token: str
    refresh_token: str
    token_type: str = "Bearer"
    expires_in: int = Field(description="Срок жизни access token, секунды")
    refresh_expires_in: int


class PasswordForgotRequest(CamelModel):
    email: EmailStr


class PasswordResetRequest(CamelModel):
    token: str = Field(max_length=200)
    new_password: str

    _password = field_validator("new_password")(validate_password)


class PasswordChangeRequest(CamelModel):
    current_password: str = Field(max_length=128)
    new_password: str

    _password = field_validator("new_password")(validate_password)


class EmailVerifyRequest(CamelModel):
    token: str = Field(max_length=200)


class PhoneOtpRequest(CamelModel):
    phone: str = Field(max_length=20)


# ── Admin ────────────────────────────────────────────────────────────────────


class AdminLoginResponse(CamelModel):
    status: str = Field(description="authenticated")
    tokens: TokenResponse
