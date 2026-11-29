"""Typed schemas for ``store_settings`` keys. Admin updates are validated against these."""

from __future__ import annotations

from typing import Literal

from pydantic import Field, HttpUrl

from app.core.schemas import CamelModel
from app.modules.wardrobe.settings import VirtualWardrobeSettings


class BrandSettings(CamelModel):
    name: str = Field("SKOS", max_length=60)
    slogan: str = Field("Хороший стиль должен быть доступен каждому", max_length=200)
    logo_url: str | None = Field(None, max_length=500)
    logo_inverse_url: str | None = Field(None, max_length=500)
    translations: dict[str, dict[str, str]] = {}


class ContactsSettings(CamelModel):
    phone: str | None = Field(None, max_length=30)
    email: str | None = Field(None, max_length=254)
    hours: str | None = Field(None, max_length=200)
    address: str | None = Field(None, max_length=300)


class SocialLink(CamelModel):
    id: Literal["instagram", "telegram", "vk", "tiktok", "youtube", "ok", "dzen", "whatsapp"]
    url: HttpUrl


class SocialsSettings(CamelModel):
    links: list[SocialLink] = []


class SeoSettings(CamelModel):
    default_title: str = Field(max_length=200)
    title_template: str = Field("%s | SKOS", max_length=100)
    default_description: str = Field(max_length=400)
    og_image_url: str | None = Field(None, max_length=500)


class CheckoutSettings(CamelModel):
    guest_checkout_enabled: bool = True


class ReturnsPolicySettings(CamelModel):
    window_days: int = Field(7, ge=0, le=365)
    requires_legal_review: bool = True
    note: str = Field("", max_length=1000)


class DataRetentionSettings(CamelModel):
    guest_cart_days: int = Field(30, ge=1, le=3650)
    customer_cart_days: int = Field(180, ge=1, le=3650)
    session_days: int = Field(30, ge=1, le=3650)
    unpaid_order_pii_years: int = Field(1, ge=1, le=20)
    order_pii_years: int = Field(5, ge=1, le=20)
    audit_log_years: int = Field(3, ge=1, le=20)
    notification_days: int = Field(180, ge=1, le=3650)
    requires_legal_review: bool = True


class LaunchChecklistSettings(CamelModel):
    """Launch-readiness items that cannot be detected automatically and are confirmed by a responsible person."""

    payments_sandbox_verified: bool = False
    payments_sandbox_verified_by: str = Field("", max_length=200)
    note: str = Field("", max_length=1000)


SETTINGS_SCHEMAS: dict[str, tuple[type[CamelModel], bool]] = {
    "brand": (BrandSettings, True),
    "contacts": (ContactsSettings, True),
    "socials": (SocialsSettings, True),
    "seo": (SeoSettings, True),
    "checkout": (CheckoutSettings, True),
    "returns_policy": (ReturnsPolicySettings, True),
    "data_retention": (DataRetentionSettings, False),
    "launch_checklist": (LaunchChecklistSettings, False),
    # Not public as a whole: the storefront reads the safe subset from /public/virtual-wardrobe/settings.
    "virtual_wardrobe": (VirtualWardrobeSettings, False),
}
