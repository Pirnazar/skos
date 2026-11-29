"""``store_settings["virtual_wardrobe"]`` — availability, limits and retention of the AI try-on.

The outfit builder works regardless of these switches; they govern only the paid AI provider calls.
"""

from __future__ import annotations

from typing import Literal

from pydantic import Field, model_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.schemas import CamelModel

SETTINGS_KEY = "virtual_wardrobe"
RoleName = Literal["tops", "bottoms", "outerwear", "sets"]

# Real SKOS catalog (product types / categories of the Wildberries import and the demo seed).
DEFAULT_PRODUCT_TYPE_ROLES: dict[str, RoleName] = {
    "polo": "tops",
    "tee": "tops",
    "shirt": "tops",
    "jumper": "tops",
    "cardigan": "tops",
    "trousers": "bottoms",
    "jeans": "bottoms",
    "blazer": "outerwear",
    "jacket": "outerwear",
    "coat": "outerwear",
    "suit": "sets",
    "tracksuit": "sets",
}
DEFAULT_CATEGORY_ROLES: dict[str, RoleName] = {
    "shirts": "tops",
    "polo": "tops",
    "knitwear": "tops",
    "trousers": "bottoms",
    "outerwear": "outerwear",
    "suits": "sets",
    "sportswear": "sets",
}


class VirtualWardrobeSettings(CamelModel):
    enabled: bool = Field(False, description="AI-примерка включена (сборка образов работает всегда)")
    provider: Literal["mock", "fashn"] = "mock"
    # tryon-max has a different input schema (product_image, generation_mode, resolution) and costs 1–5 credits.
    fashn_model: Literal["tryon-v1.6", "tryon-max"] = "tryon-v1.6"
    fashn_mode: Literal["performance", "balanced", "quality"] = "balanced"
    fashn_max_resolution: Literal["1k", "2k", "4k"] = "1k"
    daily_try_on_limit: int = Field(5, ge=0, le=100, description="Примерок на покупателя за 24 часа")
    daily_ip_limit: int = Field(15, ge=0, le=1000, description="Примерок с одного IP за 24 часа")
    global_daily_limit: int = Field(200, ge=0, le=100_000, description="Потолок расходов: примерок в сутки всего")
    max_concurrent_jobs: int = Field(2, ge=1, le=20, description="FASHN по умолчанию допускает 6 одновременных")
    allowed_categories: list[RoleName] = Field(default_factory=lambda: ["tops", "bottoms", "outerwear"])
    max_upload_bytes: int = Field(8 * 1_048_576, ge=256 * 1024, le=10 * 1_048_576)
    retention_days: int = Field(3, ge=1, le=30, description="Срок хранения фото и результатов")
    consent_version: str = Field("2026-10-24", min_length=4, max_length=20)
    product_type_roles: dict[str, RoleName] = Field(default_factory=lambda: dict(DEFAULT_PRODUCT_TYPE_ROLES))
    category_roles: dict[str, RoleName] = Field(default_factory=lambda: dict(DEFAULT_CATEGORY_ROLES))
    # Reserved for future work. Not implemented in the MVP and never shown as ready to customers.
    ar_mirror_enabled: bool = False
    avatar3d_enabled: bool = Field(False, alias="avatar3dEnabled")

    @model_validator(mode="after")
    def _dedupe(self) -> VirtualWardrobeSettings:
        self.allowed_categories = list(dict.fromkeys(self.allowed_categories))
        return self


async def load_settings(session: AsyncSession) -> VirtualWardrobeSettings:
    from app.modules.content.models import StoreSetting

    row = await session.get(StoreSetting, SETTINGS_KEY)
    if row is None:
        return VirtualWardrobeSettings()
    try:
        return VirtualWardrobeSettings.model_validate(row.value)
    except ValueError:
        # A broken stored value must not take the storefront down: fall back to safe defaults (AI off).
        return VirtualWardrobeSettings()


def role_for(settings: VirtualWardrobeSettings, product_type_code: str | None, category_slug: str) -> str | None:
    if product_type_code and product_type_code in settings.product_type_roles:
        return settings.product_type_roles[product_type_code]
    return settings.category_roles.get(category_slug)


def provider_category(role: str, model_name: str) -> str:
    """FASHN tryon-v1.6 accepts tops | bottoms | one-pieces | auto. It has no ``outerwear``: jackets and blazers are
    upper-body garments → ``tops``. Suits / tracksuits are two-piece outfits → ``auto`` (full outfit swap).
    tryon-max has no category field at all; the value is kept only for statistics."""
    if model_name == "tryon-max":
        return "auto"
    return {"tops": "tops", "outerwear": "tops", "bottoms": "bottoms"}.get(role, "auto")
