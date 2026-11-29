from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import Field

from app.core.schemas import CamelModel, Money

Reason = Literal["size_mismatch", "not_as_described", "defect", "changed_mind", "wrong_item", "other"]


class ReturnItemIn(CamelModel):
    order_item_id: str
    quantity: int = Field(ge=1, le=99)
    reason: Reason | None = None


class ReturnCreate(CamelModel):
    reason: Reason
    comment: str = Field("", max_length=1000)
    items: list[ReturnItemIn] = Field(min_length=1, max_length=50)


class ReturnItemOut(CamelModel):
    id: str
    order_item_id: str
    name: str
    sku: str
    quantity: int
    reason: str | None = None
    condition: str | None = None
    restocked: bool = False


class ReturnOut(CamelModel):
    id: str
    number: str
    order_id: str
    order_number: str
    status: str
    reason: str
    customer_comment: str
    decision_comment: str | None = None
    items: list[ReturnItemOut]
    refund_amount: Money | None = None
    created_at: datetime
    decided_at: datetime | None = None
    received_at: datetime | None = None
    refunded_at: datetime | None = None


class ReturnDecision(CamelModel):
    comment: str = Field("", max_length=1000)


class ReceivedItem(CamelModel):
    return_item_id: str
    condition: Literal["resellable", "damaged"]


class ReturnReceive(CamelModel):
    items: list[ReceivedItem] = Field(min_length=1)
    comment: str = Field("", max_length=1000)


class ReturnRefund(CamelModel):
    refund_shipping: bool = False
    comment: str = Field("", max_length=300)
