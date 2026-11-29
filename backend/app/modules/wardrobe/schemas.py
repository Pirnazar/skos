from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import Field, field_validator

from app.core.schemas import CamelModel
from app.modules.catalog.schemas import ProductSummaryOut

Role = Literal["tops", "bottoms", "outerwear", "sets"]


# ── Catalog ──────────────────────────────────────────────────────────────────


class WardrobeItemOut(ProductSummaryOut):
    """A real catalog product (prices/stock are the live storefront values) with its wardrobe role."""

    role: Role
    try_on_available: bool
    # category_not_supported | garment_image_unavailable | demo_image
    try_on_unavailable_reason: str | None = None


class WardrobeCatalogOut(CamelModel):
    items: list[WardrobeItemOut]
    page: int
    page_size: int
    total: int


# ── Public settings ──────────────────────────────────────────────────────────


class TryOnAvailabilityOut(CamelModel):
    enabled: bool
    available: bool
    # disabled | provider_not_configured | mock_provider_disabled | storage_not_configured
    reason: str | None = None
    provider: str
    is_demo: bool = Field(description="Результат не генерируется AI (mock-провайдер) и маркируется как демо")


class PublicSettingsOut(CamelModel):
    try_on: TryOnAvailabilityOut
    daily_try_on_limit: int
    max_upload_bytes: int
    accepted_types: list[str]
    retention_days: int
    allowed_categories: list[Role]
    consent_version: str
    product_type_roles: dict[str, Role]
    category_roles: dict[str, Role]
    features: dict[str, bool]


# ── Assets, consent, jobs ────────────────────────────────────────────────────


class AssetOut(CamelModel):
    id: uuid.UUID
    url: str = Field(description="Временная подписанная ссылка относительно /virtual-wardrobe/")
    width: int
    height: int
    expires_at: datetime


class ConsentOut(CamelModel):
    granted: bool
    terms_version: str | None = None
    current_version: str
    granted_at: datetime | None = None


class ConsentIn(CamelModel):
    terms_version: str = Field(max_length=20)


class TryOnCreate(CamelModel):
    asset_id: uuid.UUID
    product_variant_id: uuid.UUID


class TryOnOut(CamelModel):
    id: uuid.UUID
    status: Literal["pending", "processing", "completed", "failed", "expired", "deleted"]
    role: Role
    category: str
    product_variant_id: uuid.UUID | None
    product_id: uuid.UUID | None
    original_url: str | None
    result_url: str | None
    error_code: str | None
    retryable: bool
    is_demo: bool
    provider: str
    created_at: datetime
    finished_at: datetime | None
    expires_at: datetime


class QuotaOut(CamelModel):
    limit: int
    used: int
    remaining: int


class TryOnListOut(CamelModel):
    items: list[TryOnOut]
    quota: QuotaOut


# ── Looks ────────────────────────────────────────────────────────────────────


class LookItemIn(CamelModel):
    product_variant_id: uuid.UUID
    role: Role


def _unique_roles(items: list[LookItemIn]) -> list[LookItemIn]:
    roles = [i.role for i in items]
    if len(roles) != len(set(roles)):
        raise ValueError("duplicateRole")
    if "sets" in roles and ({"tops", "bottoms"} & set(roles)):
        raise ValueError("setConflictsWithTopBottom")
    return items


class LookCreate(CamelModel):
    name: str = Field(min_length=1, max_length=80)
    items: list[LookItemIn] = Field(min_length=1, max_length=4)
    preview_try_on_id: uuid.UUID | None = None
    client_ref: str | None = Field(None, max_length=64)

    _items = field_validator("items")(_unique_roles)

    @field_validator("name")
    @classmethod
    def _strip(cls, value: str) -> str:
        value = "".join(ch for ch in value if ch.isprintable()).strip()
        if not value:
            raise ValueError("required")
        return value


class LookUpdate(CamelModel):
    name: str | None = Field(None, min_length=1, max_length=80)
    items: list[LookItemIn] | None = Field(None, min_length=1, max_length=4)
    preview_try_on_id: uuid.UUID | None = None
    clear_preview: bool = False

    _items = field_validator("items")(lambda v: _unique_roles(v) if v is not None else v)


class LookImport(CamelModel):
    looks: list[LookCreate] = Field(max_length=20)


class LookItemOut(CamelModel):
    product_variant_id: uuid.UUID
    product_id: uuid.UUID
    role: Role


class LookOut(CamelModel):
    id: uuid.UUID
    name: str
    items: list[LookItemOut]
    preview_url: str | None
    client_ref: str | None
    created_at: datetime
    updated_at: datetime


# ── Admin ────────────────────────────────────────────────────────────────────


class AdminStatsOut(CamelModel):
    days: int
    jobs_total: int
    by_status: dict[str, int]
    by_error: dict[str, int]
    by_role: dict[str, int]
    success_rate: float | None
    avg_duration_seconds: float | None
    credits_used: int
    unique_users: int
    looks_created: int
    users_with_looks: int
    try_on_users_ordered: int = Field(description="Покупатели с примеркой, затем заказавшие примеренный вариант")
    conversion_rate: float | None
    provider_configured: bool
    active_jobs: int
