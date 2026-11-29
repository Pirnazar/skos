"""Payments: creation, webhook processing, status sync, cancellation and refunds.

Safety rules:
* An order becomes ``paid`` only after the provider confirms it (authenticated webhook → re-fetch from API).
  A frontend redirect to the success page changes nothing.
* Webhooks are deduplicated by (provider, dedupe_key) — replays are acknowledged and ignored.
* Amount, currency, order id and provider payment id must all match before a payment is applied.
* At most one live payment per order (partial unique index) → no double charge.
* Refunds lock the payment row, are bounded by the captured amount and keyed by an idempotency key.
"""

from __future__ import annotations

import logging
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import AppError, ConflictError, IntegrationError, ValidationFailed
from app.integrations.payments import OFFLINE_PROVIDER, get_payment_provider
from app.integrations.payments.base import CreatePayment, ProviderPayment, WebhookRequest, to_decimal_string
from app.modules.admin.audit import SYSTEM_ACTOR, Actor
from app.modules.admin.audit import record as audit
from app.modules.notifications.service import enqueue_email
from app.modules.orders import service as orders
from app.modules.orders.models import ActorType, Order, OrderStatus, PaymentStatus
from app.modules.payments import fiscal
from app.modules.payments.models import (
    Payment,
    PaymentEvent,
    PaymentKind,
    ReceiptType,
    Refund,
    RefundStatus,
    TransactionStatus,
)

logger = logging.getLogger("skos.payments")
LIVE_STATUSES = (TransactionStatus.pending, TransactionStatus.waiting_for_capture, TransactionStatus.succeeded)


def _now() -> datetime:
    return datetime.now(UTC)


async def _live_payment(session: AsyncSession, order_id: uuid.UUID, *, lock: bool = False) -> Payment | None:
    stmt = select(Payment).where(Payment.order_id == order_id, Payment.status.in_(LIVE_STATUSES))
    if lock:
        stmt = stmt.with_for_update()
    return await session.scalar(stmt)


async def start_payment(session: AsyncSession, order: Order, return_url: str | None = None) -> Payment:
    """Creates (or returns the existing) online payment for an order awaiting payment.
    The caller must hold a row lock on the order."""
    if order.payment_kind != PaymentKind.online:
        raise ConflictError("Для этого заказа онлайн-оплата не предусмотрена", code="payment_not_online")
    if order.status != OrderStatus.pending_payment or order.payment_status not in (
        PaymentStatus.pending,
        PaymentStatus.failed,
    ):
        raise ConflictError("Заказ не ожидает оплаты", code="payment_not_expected")
    existing = await _live_payment(session, order.id)
    if existing is not None:
        if existing.status == TransactionStatus.succeeded:
            raise ConflictError("Заказ уже оплачен", code="already_paid")
        if existing.confirmation_url:
            return existing

    provider = get_payment_provider(order.payment_provider)
    payment = Payment(
        order_id=order.id,
        provider=provider.code,
        idempotency_key=uuid.uuid4().hex,
        amount=order.total_amount,
        currency=order.currency,
        status=TransactionStatus.pending,
    )
    session.add(payment)
    try:
        await session.flush()
    except IntegrityError as exc:
        raise ConflictError("Платёж уже создаётся", code="payment_in_progress") from exc

    receipt = fiscal.build_receipt(order, payment_mode="full_prepayment")
    try:
        remote = await provider.create_payment(
            CreatePayment(
                order_id=str(order.id),
                order_number=order.number,
                amount=order.total_amount,
                currency=order.currency,
                description=f"Заказ {order.number}",
                return_url=return_url or f"{get_settings().payment_return_url}?order={order.id}",
                idempotency_key=payment.idempotency_key,
                receipt=receipt,
            )
        )
    except AppError as exc:
        payment.status = TransactionStatus.failed
        payment.failure_reason = exc.code
        await session.commit()
        raise
    payment.provider_payment_id = remote.provider_payment_id
    payment.confirmation_url = remote.confirmation_url
    payment.raw = remote.raw
    with_payment = fiscal.sends_receipt_with_payment(provider.code)
    fiscal.record(
        session,
        order,
        receipt,
        type_=ReceiptType.income,
        provider=provider.code,
        payment_id=payment.id,
        sent_with_payment=with_payment,
    )
    if order.payment_status == PaymentStatus.failed:
        orders.set_payment_status(session, order, PaymentStatus.pending, SYSTEM_ACTOR, ActorType.system)
    return payment


async def _apply_remote(session: AsyncSession, payment: Payment, remote: ProviderPayment) -> str:
    """Applies the authoritative provider state to our payment + order. Returns a processing result code."""
    order = await orders.lock_order(session, payment.order_id)
    mismatch = []
    if remote.provider_payment_id != payment.provider_payment_id:
        mismatch.append("payment_id")
    if remote.amount != payment.amount:
        mismatch.append("amount")
    if remote.currency != payment.currency:
        mismatch.append("currency")
    if remote.order_id and remote.order_id != str(payment.order_id):
        mismatch.append("order_id")
    if payment.amount != order.total_amount:
        mismatch.append("order_total")
    if mismatch:
        order.requires_attention = True
        order.attention_reason = f"Несовпадение данных платежа: {', '.join(mismatch)}"
        await audit(
            session,
            SYSTEM_ACTOR,
            "payment.mismatch",
            entity_type="order",
            entity_id=order.id,
            changes={"mismatch": mismatch, "paymentId": str(payment.id)},
            result="failed",
            category="security",
        )
        logger.warning("payment_mismatch", extra={"order_id": str(order.id), "fields": mismatch})
        return "mismatch"

    payment.raw = remote.raw
    if remote.status == payment.status:
        return "no_change"
    if payment.status == TransactionStatus.succeeded:
        return "ignored_final"  # never downgrade a captured payment from a stale notification
    payment.status = remote.status
    if remote.status == TransactionStatus.succeeded:
        payment.captured_at = _now()
        await orders.mark_paid(session, order, payment)
        return "paid"
    if remote.status in (TransactionStatus.cancelled, TransactionStatus.failed):
        payment.failure_reason = (remote.raw.get("cancellation_details") or {}).get("reason") if remote.raw else None
        if order.status == OrderStatus.pending_payment:
            orders.set_payment_status(session, order, PaymentStatus.failed, SYSTEM_ACTOR, ActorType.provider)
        return remote.status
    return "updated"


async def handle_webhook(session: AsyncSession, provider_code: str, request: WebhookRequest) -> str:
    provider = get_payment_provider(provider_code)
    event = provider.authenticate_webhook(request)  # raises 401 on failure

    inserted = await session.scalar(
        insert(PaymentEvent)
        .values(
            id=uuid.uuid4(),
            provider=provider.code,
            dedupe_key=event.dedupe_key[:200],
            event_type=event.event_type[:80],
            provider_payment_id=event.provider_payment_id,
            payload=event.payload,
        )
        .on_conflict_do_nothing(constraint="uq_payment_events_dedupe")
        .returning(PaymentEvent.id)
    )
    if inserted is None:
        await session.rollback()
        return "duplicate"
    event_row = await session.get(PaymentEvent, inserted)
    assert event_row is not None

    payment = None
    if event.provider_payment_id:
        payment = await session.scalar(
            select(Payment)
            .where(Payment.provider == provider.code, Payment.provider_payment_id == event.provider_payment_id)
            .with_for_update()
        )
    if payment is None:
        event_row.processing_result = "unknown_payment"
        event_row.processed_at = _now()
        await session.commit()
        return "unknown_payment"

    event_row.payment_id = payment.id
    try:
        remote = await provider.get_payment(payment.provider_payment_id)  # authoritative state
    except AppError as exc:
        # Do not mark processed: let the provider retry (non-2xx), the event row is rolled back too.
        await session.rollback()
        raise IntegrationError("Не удалось проверить платёж у провайдера", code="payment_verification_failed") from exc
    result = await _apply_remote(session, payment, remote)
    event_row.processing_result = result
    event_row.processed_at = _now()
    await session.commit()
    return result


async def refresh_from_provider(session: AsyncSession, order: Order) -> bool:
    """Polls the provider for the order's live payment. Returns True if the order became paid."""
    payment = await _live_payment(session, order.id, lock=True)
    if payment is None or not payment.provider_payment_id or payment.provider == OFFLINE_PROVIDER:
        return False
    try:
        remote = await get_payment_provider(payment.provider).get_payment(payment.provider_payment_id)
    except AppError:
        logger.warning("payment_poll_failed", extra={"payment_id": str(payment.id)})
        return False
    return await _apply_remote(session, payment, remote) == "paid"


async def sync_pending(session: AsyncSession, older_than_minutes: int = 5, batch: int = 50) -> int:
    """Safety net for lost webhooks."""
    threshold = _now() - timedelta(minutes=older_than_minutes)
    order_ids = (
        await session.scalars(
            select(Payment.order_id)
            .where(
                Payment.status == TransactionStatus.pending,
                Payment.created_at <= threshold,
                Payment.provider_payment_id.is_not(None),
            )
            .limit(batch)
        )
    ).all()
    updated = 0
    for order_id in order_ids:
        order = await orders.lock_order(session, order_id)
        if await refresh_from_provider(session, order):
            updated += 1
        await session.commit()
    return updated


async def cancel_pending_payment(session: AsyncSession, order: Order) -> None:
    payment = await _live_payment(session, order.id, lock=True)
    if payment is None or payment.status == TransactionStatus.succeeded:
        return
    payment.status = TransactionStatus.cancelled
    if payment.provider_payment_id and payment.provider != OFFLINE_PROVIDER:
        try:
            await get_payment_provider(payment.provider).cancel_payment(
                payment.provider_payment_id, f"cancel-{payment.id}"
            )
        except AppError:
            logger.warning("payment_cancel_failed", extra={"payment_id": str(payment.id)})


async def record_offline_payment(
    session: AsyncSession, order: Order, actor: Actor, amount: int | None = None
) -> Payment:
    """Cash / card on delivery collected by courier or at pickup — confirmed by staff."""
    if order.payment_kind == PaymentKind.online:
        raise ConflictError("Онлайн-оплата подтверждается только платёжным провайдером", code="payment_online_only")
    if order.payment_status != PaymentStatus.awaiting_on_delivery:
        raise ConflictError("Оплата уже учтена или заказ отменён", code="payment_not_expected")
    amount = amount if amount is not None else order.total_amount
    if amount != order.total_amount:
        raise ValidationFailed("Сумма должна совпадать с суммой заказа", field_errors={"amount": ["mismatch"]})
    payment = Payment(
        order_id=order.id,
        provider=OFFLINE_PROVIDER,
        provider_payment_id=f"offline-{order.id}",
        idempotency_key=f"offline-{order.id}",
        amount=amount,
        currency=order.currency,
        status=TransactionStatus.succeeded,
        captured_at=_now(),
    )
    session.add(payment)
    order.paid_amount = amount
    order.paid_at = _now()
    orders.set_payment_status(session, order, PaymentStatus.paid, actor, ActorType.admin)
    fiscal.record(
        session,
        order,
        fiscal.build_receipt(order, payment_mode="full_payment"),
        type_=ReceiptType.income,
        provider=OFFLINE_PROVIDER,
        payment_id=payment.id,
    )
    await audit(
        session,
        actor,
        "order.payment_offline_recorded",
        entity_type="order",
        entity_id=order.id,
        changes={"amount": amount},
    )
    return payment


async def refund_order(
    session: AsyncSession,
    order: Order,
    *,
    amount: int,
    reason: str,
    actor: Actor,
    idempotency_key: str,
    return_id: uuid.UUID | None = None,
    receipt_items=None,  # type: ignore[no-untyped-def]
) -> Refund:
    """Refunds money for an order (full or partial). Idempotent by ``idempotency_key``."""
    existing = await session.scalar(select(Refund).where(Refund.idempotency_key == idempotency_key))
    if existing is not None:
        return existing
    if amount <= 0:
        raise ValidationFailed("Сумма возврата должна быть больше нуля", field_errors={"amount": ["min"]})
    payment = await session.scalar(
        select(Payment)
        .where(Payment.order_id == order.id, Payment.status == TransactionStatus.succeeded)
        .with_for_update()
    )
    if payment is None:
        raise ConflictError("По заказу нет проведённой оплаты", code="no_captured_payment")
    reserved_for_refunds = await session.scalar(
        select(func.coalesce(func.sum(Refund.amount), 0)).where(
            Refund.payment_id == payment.id, Refund.status.in_((RefundStatus.pending, RefundStatus.succeeded))
        )
    )
    refundable = payment.amount - int(reserved_for_refunds or 0)
    if amount > refundable:
        raise ConflictError(
            "Сумма возврата превышает доступную",
            code="refund_exceeds_captured",
            details={"refundable": refundable, "requested": amount},
        )
    is_manual = payment.provider == OFFLINE_PROVIDER
    refund = Refund(
        order_id=order.id,
        payment_id=payment.id,
        return_id=return_id,
        provider=payment.provider,
        idempotency_key=idempotency_key,
        amount=amount,
        currency=payment.currency,
        status=RefundStatus.pending,
        is_manual=is_manual,
        reason=reason[:300],
        requested_by=actor.user_id,
    )
    session.add(refund)
    await session.flush()

    items = receipt_items if receipt_items is not None else None
    receipt = fiscal.build_receipt(order, payment_mode="full_payment", items=items)
    if is_manual:
        refund.status = RefundStatus.succeeded
    else:
        remote = await get_payment_provider(payment.provider).create_refund(
            payment.provider_payment_id or "", amount, payment.currency, idempotency_key, receipt
        )
        refund.provider_refund_id = remote.provider_refund_id
        refund.raw = remote.raw
        refund.status = remote.status
    fiscal.record(
        session,
        order,
        receipt,
        type_=ReceiptType.income_return,
        provider=payment.provider,
        refund_id=refund.id,
        sent_with_payment=fiscal.sends_receipt_with_payment(payment.provider),
    )
    if refund.status == RefundStatus.succeeded:
        apply_refund_success(session, order, payment, refund, actor)
    await audit(
        session,
        actor,
        "order.refund",
        entity_type="order",
        entity_id=order.id,
        changes={"amount": amount, "status": refund.status, "refundId": str(refund.id), "manual": is_manual},
    )
    return refund


def apply_refund_success(session: AsyncSession, order: Order, payment: Payment, refund: Refund, actor: Actor) -> None:
    refund.completed_at = _now()
    payment.refunded_amount += refund.amount
    order.refunded_amount += refund.amount
    status = PaymentStatus.refunded if order.refunded_amount >= order.paid_amount else PaymentStatus.partially_refunded
    orders.set_payment_status(session, order, status, actor, ActorType.admin if actor.user_id else ActorType.system)
    if order.customer_email:
        enqueue_email(
            session,
            to=order.customer_email,
            template="refund_completed",
            locale=order.locale,
            params={"number": order.number, "amount": f"{to_decimal_string(refund.amount)} {refund.currency}"},
            order_id=order.id,
        )
