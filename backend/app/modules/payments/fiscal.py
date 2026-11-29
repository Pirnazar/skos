"""54-ФЗ fiscalization data.

Online prepayment → receipt «предоплата 100%» (sent together with the payment when the acquirer's fiscal
service is enabled). At hand-over of goods → receipt «полный расчёт» (зачёт предоплаты) which, for marked
goods, must contain the marking codes. Refund → «возврат прихода».

Status: the receipt data is built and stored; actual registration requires an online cash register (ОФД /
acquirer fiscal service) to be contracted and configured — until then receipts stay ``pending`` and the
compliance readiness check reports it.
"""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.integrations.payments.base import Receipt, ReceiptItem
from app.modules.compliance.models import MarkingCode
from app.modules.orders.models import Order, OrderItem
from app.modules.payments.models import FiscalReceipt, ReceiptStatus, ReceiptType


def build_receipt(
    order: Order,
    *,
    payment_mode: str,
    items: list[tuple[OrderItem, int]] | None = None,
    marking_codes: dict[uuid.UUID, list[str]] | None = None,
) -> Receipt:
    lines = items if items is not None else [(item, item.quantity) for item in order.items]
    receipt_items = []
    for item, quantity in lines:
        receipt_items.append(
            ReceiptItem(
                name=f"{item.product_name} {item.color_name} {item.size_label}".strip(),
                quantity=quantity,
                unit_price=item.unit_paid_price,
                vat_code=item.vat_code,
                payment_mode=payment_mode,
                marking_codes=(marking_codes or {}).get(item.id, []),
            )
        )
    if order.shipping_amount:
        receipt_items.append(
            ReceiptItem(
                name="Доставка",
                quantity=1,
                unit_price=order.shipping_amount,
                vat_code=(order.tax_details or {}).get("shippingVatCode", "none"),
                payment_mode=payment_mode,
                payment_subject="service",
            )
        )
    return Receipt(
        customer_email=order.customer_email or None,
        customer_phone=order.customer_phone or None,
        items=receipt_items,
        currency=order.currency,
    )


def receipt_to_dict(receipt: Receipt) -> dict:
    return {
        "customerEmail": receipt.customer_email,
        "customerPhone": receipt.customer_phone,
        "currency": receipt.currency,
        "items": [
            {
                "name": i.name,
                "quantity": i.quantity,
                "unitPrice": i.unit_price,
                "vatCode": i.vat_code,
                "paymentMode": i.payment_mode,
                "paymentSubject": i.payment_subject,
                "markingCodes": i.marking_codes,
            }
            for i in receipt.items
        ],
    }


def record(
    session: AsyncSession,
    order: Order,
    receipt: Receipt,
    *,
    type_: ReceiptType,
    provider: str,
    payment_id: uuid.UUID | None = None,
    refund_id: uuid.UUID | None = None,
    sent_with_payment: bool = False,
) -> FiscalReceipt:
    if sent_with_payment:
        status = ReceiptStatus.sent_with_payment
    elif order.currency != "RUB":
        status = ReceiptStatus.not_required  # 54-ФЗ applies to settlements in Russia
    else:
        status = ReceiptStatus.pending
    row = FiscalReceipt(
        order_id=order.id,
        payment_id=payment_id,
        refund_id=refund_id,
        type=type_,
        status=status,
        provider=provider,
        payload=receipt_to_dict(receipt),
    )
    session.add(row)
    return row


def sends_receipt_with_payment(provider: str) -> bool:
    return provider == "yookassa" and get_settings().yookassa_send_receipt


async def marking_codes_by_item(session: AsyncSession, order: Order) -> dict[uuid.UUID, list[str]]:
    rows = (
        await session.execute(
            select(MarkingCode.order_item_id, MarkingCode.code).where(
                MarkingCode.order_item_id.in_([i.id for i in order.items])
            )
        )
    ).all()
    out: dict[uuid.UUID, list[str]] = {}
    for item_id, code in rows:
        out.setdefault(item_id, []).append(code)
    return out
