from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from pydantic import Field

from app.core.schemas import CamelModel
from app.modules.catalog.schemas import ProductSummaryOut


class MeOut(CamelModel):
    """Contract §6 ``GET /me`` + account extras. Never contains secrets (hashes, MFA seeds, tokens)."""

    id: str
    first_name: str
    last_name: str
    email: str
    phone: str
    marketing_consent: bool
    email_verified: bool
    locale: str
    market: str
    birth_date: date | None = None
    created_at: datetime


class MeUpdate(CamelModel):
    first_name: str | None = Field(None, max_length=60)
    last_name: str | None = Field(None, max_length=60)
    phone: str | None = Field(None, max_length=20)
    locale: Literal["ru", "tk"] | None = None
    market: Literal["RU", "TM"] | None = None
    birth_date: date | None = None


class AddressIn(CamelModel):
    label: str = Field("", max_length=60)
    recipient_name: str = Field("", max_length=120)
    phone: str = Field("", max_length=20)
    country: Literal["RU", "TM"]
    region: str = Field(max_length=32)
    city: str = Field(min_length=2, max_length=120)
    address_line: str = Field(min_length=5, max_length=250)
    postal_code: str = Field("", max_length=12)
    is_default: bool = False


class AddressOut(CamelModel):
    id: str
    label: str
    recipient_name: str = ""
    phone: str = ""
    country: str
    region: str
    city: str
    address_line: str
    postal_code: str
    is_default: bool


class FavoritesOut(CamelModel):
    product_ids: list[str]
    products: list[ProductSummaryOut]


class FavoritesMerge(CamelModel):
    product_ids: list[str] = Field(max_length=200)


class ConsentStatus(CamelModel):
    type: str
    granted: bool
    document_version: str | None = None
    updated_at: datetime | None = None


class MarketingConsentUpdate(CamelModel):
    granted: bool
    channel: Literal["email", "sms"] = "email"


class DataRequestIn(CamelModel):
    type: Literal["access", "deletion", "rectification", "restriction", "consent_withdrawal"]
    details: str = Field("", max_length=2000)


class DataRequestOut(CamelModel):
    id: str
    type: str
    status: str
    created_at: datetime
    due_at: datetime
    resolution: str | None = None
