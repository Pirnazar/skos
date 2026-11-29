"""Shared DTO building blocks. JSON bodies use camelCase; query params use snake_case (API contract §1)."""

from __future__ import annotations

from typing import Generic, TypeVar

from pydantic import BaseModel, ConfigDict, Field, model_serializer
from pydantic.alias_generators import to_camel

T = TypeVar("T")


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, from_attributes=True)


class OmitNoneModel(CamelModel):
    """Drops keys whose value is None — for fields the frontend declares as optional (undefined, not null)."""

    @model_serializer(mode="wrap")
    def _omit_none(self, handler):  # type: ignore[no-untyped-def]
        data = handler(self)
        return {k: v for k, v in data.items() if v is not None} if isinstance(data, dict) else data


class Money(CamelModel):
    """Integer minor units (kopecks / tenge). Floats are never used for money."""

    amount: int = Field(examples=[499000])
    currency: str = Field(examples=["RUB"])


def money(amount: int | None, currency: str) -> Money | None:
    return None if amount is None else Money(amount=amount, currency=currency)


class Page(CamelModel, Generic[T]):
    items: list[T]
    page: int
    page_size: int
    total: int


class OkResponse(CamelModel):
    ok: bool = True


class PageParams(CamelModel):
    page: int = Field(1, ge=1)
    page_size: int = Field(24, ge=1, le=200)

    @property
    def offset(self) -> int:
        return (self.page - 1) * self.page_size
