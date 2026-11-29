import uuid

from sqlalchemy import select

from app.integrations.payments.mock import MockProvider, sign
from app.modules.compliance.models import MarkingCode
from app.modules.inventory.models import Inventory, InventoryMovement
from app.modules.payments.models import FiscalReceipt, PaymentEvent, Refund
from tests.factories import admin_headers, customer_tokens, draft, place_order

PUBLIC = "/api/v1/public"
ADMIN = "/api/v1/admin"
WEBHOOK = "/api/v1/webhooks/payments/mock"


async def online_order(client, store, variant="shirt-white-L", qty=1):
    r = await place_order(client, draft([(store.variants[variant], qty)], payment="online"))
    assert r.status_code == 201, r.text
    order = r.json()
    payment_id = order["payment"]["redirectUrl"].split("paymentId=")[1]
    return order, payment_id


async def send_webhook(client, payment_id, status="succeeded", amount=None, signature=None):
    body = MockProvider.simulate(payment_id, status, amount=amount)
    return await client.post(
        WEBHOOK, content=body, headers={"X-Mock-Signature": signature or sign(body), "Content-Type": "application/json"}
    )


async def get_order(client, order):
    return (await client.get(f"{PUBLIC}/orders/{order['id']}", headers={"X-Order-Token": order["orderToken"]})).json()


async def test_redirect_alone_does_not_mark_paid_webhook_does(client, session, store):
    order, payment_id = await online_order(client, store)
    assert order["payment"]["required"] is True
    # The customer returning from the payment page changes nothing until the provider confirms.
    assert (await get_order(client, order))["paymentStatus"] == "pending"
    r = await send_webhook(client, payment_id)
    assert r.status_code == 200
    paid = await get_order(client, order)
    assert paid["paymentStatus"] == "paid" and paid["lifecycleStatus"] == "paid" and paid["status"] == "confirmed"
    receipts = (await session.scalars(select(FiscalReceipt))).all()
    assert [r.type for r in receipts] == ["income"] and receipts[0].payload["items"][0][
        "paymentMode"
    ] == "full_prepayment"


async def test_webhook_signature_and_duplicates(client, session, store):
    order, payment_id = await online_order(client, store)
    forged = await send_webhook(client, payment_id, signature="0" * 64)
    assert forged.status_code == 401
    body = MockProvider.simulate(payment_id, "succeeded")
    headers = {"X-Mock-Signature": sign(body), "Content-Type": "application/json"}
    first = await client.post(WEBHOOK, content=body, headers=headers)
    second = await client.post(WEBHOOK, content=body, headers=headers)  # provider retry of the same event
    assert first.status_code == second.status_code == 200
    events = (await session.scalars(select(PaymentEvent))).all()
    assert len(events) == 1 and events[0].processing_result == "paid"


async def test_amount_mismatch_is_not_applied(client, store):
    order, payment_id = await online_order(client, store)
    await send_webhook(client, payment_id, amount=100)  # provider reports a different amount
    state = await get_order(client, order)
    assert state["paymentStatus"] == "pending"


async def test_mismatch_flags_order_for_attention(client, session, store):
    order, payment_id = await online_order(client, store)
    await send_webhook(client, payment_id, amount=100)
    admin = await admin_headers(client, session)
    detail = (await client.get(f"{ADMIN}/orders/{order['id']}", headers=admin)).json()
    assert detail["requiresAttention"] is True and "amount" in detail["attentionReason"]


async def test_no_double_payment_session(client, store):
    order, payment_id = await online_order(client, store)
    again = await client.post(f"{PUBLIC}/orders/{order['id']}/payment", headers={"X-Order-Token": order["orderToken"]})
    assert again.status_code == 200 and payment_id in again.json()["redirectUrl"]
    await send_webhook(client, payment_id)
    paid = await client.post(f"{PUBLIC}/orders/{order['id']}/payment", headers={"X-Order-Token": order["orderToken"]})
    assert paid.status_code == 409


async def test_forbidden_transitions(client, session, store):
    admin = await admin_headers(client, session)
    order = (await place_order(client, draft([(store.variants["tee-black-M"], 1)]))).json()
    bad = await client.post(f"{ADMIN}/orders/{order['id']}/transitions", headers=admin, json={"to": "shipped"})
    assert bad.status_code == 409 and bad.json()["error"]["code"] == "invalid_transition"
    system_only = await client.post(f"{ADMIN}/orders/{order['id']}/transitions", headers=admin, json={"to": "paid"})
    assert system_only.status_code == 409 and system_only.json()["error"]["code"] == "system_only_transition"
    detail = (await client.get(f"{ADMIN}/orders/{order['id']}", headers=admin)).json()
    assert set(detail["allowedTransitions"]) == {"processing", "cancelled"}


async def test_fulfillment_consumes_stock_and_offline_payment(client, session, store):
    admin = await admin_headers(client, session, "order_manager")
    order = (await place_order(client, draft([(store.variants["tee-black-M"], 2)]))).json()
    for target in ("processing", "packed", "shipped"):
        r = await client.post(f"{ADMIN}/orders/{order['id']}/transitions", headers=admin, json={"to": target})
        assert r.status_code == 200, r.text
    inv = await session.scalar(
        select(Inventory).where(Inventory.variant_id == uuid.UUID(store.variants["tee-black-M"]))
    )
    assert (inv.on_hand, inv.reserved) == (3, 0)
    reasons = (await session.scalars(select(InventoryMovement.reason).order_by(InventoryMovement.created_at))).all()
    assert reasons[-2:] == ["reservation", "sale"]
    await client.post(f"{ADMIN}/orders/{order['id']}/transitions", headers=admin, json={"to": "delivered"})
    paid = await client.post(f"{ADMIN}/orders/{order['id']}/mark-paid", headers=admin)
    assert paid.json()["paymentStatus"] == "paid"
    twice = await client.post(f"{ADMIN}/orders/{order['id']}/mark-paid", headers=admin)
    assert twice.status_code == 409
    history = paid.json()["fullHistory"]
    assert [h["toStatus"] for h in history if h["kind"] == "status"] == [
        "pending_confirmation",
        "processing",
        "packed",
        "shipped",
        "delivered",
    ]


async def test_cancel_releases_stock_and_paid_cancel_refunds(client, session, store):
    admin = await admin_headers(client, session)
    order = (await place_order(client, draft([(store.variants["tee-black-M"], 2)]))).json()
    await client.post(
        f"{ADMIN}/orders/{order['id']}/transitions", headers=admin, json={"to": "cancelled", "comment": "Нет связи"}
    )
    inv = await session.scalar(
        select(Inventory).where(Inventory.variant_id == uuid.UUID(store.variants["tee-black-M"]))
    )
    assert (inv.on_hand, inv.reserved) == (5, 0)

    paid_order, payment_id = await online_order(client, store, "shirt-white-L", 1)
    await send_webhook(client, payment_id)
    r = await client.post(f"{ADMIN}/orders/{paid_order['id']}/transitions", headers=admin, json={"to": "cancelled"})
    assert r.status_code == 200 and r.json()["paymentStatus"] == "refunded"
    refunds = (await session.scalars(select(Refund))).all()
    assert len(refunds) == 1 and refunds[0].amount == paid_order["total"]["amount"]


async def test_customer_cannot_see_or_cancel_foreign_orders(client, store):
    alice = await customer_tokens(client, "alice@example.com")
    bob = await customer_tokens(client, "bob@example.com")
    order = await client.post(
        "/api/v1/customer/checkout/submit",
        headers={**alice["headers"], "Idempotency-Key": uuid.uuid4().hex},
        json=draft([(store.variants["tee-black-M"], 1)], email="alice@example.com"),
    )
    oid = order.json()["id"]
    assert (await client.get(f"/api/v1/customer/orders/{oid}", headers=alice["headers"])).status_code == 200
    assert (await client.get(f"/api/v1/customer/orders/{oid}", headers=bob["headers"])).status_code == 404
    assert (await client.post(f"/api/v1/customer/orders/{oid}/cancel", headers=bob["headers"])).status_code == 404
    assert (await client.get(f"/api/v1/me/orders/{oid}", headers=bob["headers"])).status_code == 404
    assert (await client.get(f"{PUBLIC}/orders/{oid}", headers={"X-Order-Token": "guess"})).status_code == 404


async def test_partial_refund_bounds_and_idempotency(client, session, store):
    admin = await admin_headers(client, session)
    order, payment_id = await online_order(client, store, "shirt-white-L", 2)
    await send_webhook(client, payment_id)
    url = f"{ADMIN}/orders/{order['id']}/refunds"
    no_key = await client.post(url, headers=admin, json={"amount": 1000, "reason": "Компенсация"})
    assert no_key.status_code == 400
    h = {**admin, "Idempotency-Key": "refund-key-1"}
    first = await client.post(url, headers=h, json={"amount": 100000, "reason": "Компенсация"})
    dup = await client.post(url, headers=h, json={"amount": 100000, "reason": "Компенсация"})
    assert first.status_code == dup.status_code == 201 and first.json()["id"] == dup.json()["id"]
    too_much = await client.post(
        url,
        headers={**admin, "Idempotency-Key": "refund-key-2"},
        json={"amount": order["total"]["amount"], "reason": "Слишком много"},
    )
    assert too_much.status_code == 409 and too_much.json()["error"]["code"] == "refund_exceeds_captured"
    state = await get_order(client, order)
    assert state["paymentStatus"] == "partially_refunded"


async def test_marking_codes_required_before_shipment(client, session, store):
    admin = await admin_headers(client, session)
    await client.patch(f"{ADMIN}/products/{store.shirt_id}", headers=admin, json={"requiresMarking": True})
    order = (await place_order(client, draft([(store.variants["shirt-black-M"], 1)]))).json()
    for target in ("processing", "packed"):
        await client.post(f"{ADMIN}/orders/{order['id']}/transitions", headers=admin, json={"to": target})
    blocked = await client.post(f"{ADMIN}/orders/{order['id']}/transitions", headers=admin, json={"to": "shipped"})
    assert blocked.status_code == 409 and blocked.json()["error"]["code"] == "marking_codes_required"
    code = "010460000000000121ABCDEFGHIJKLM"
    imported = await client.post(
        f"{ADMIN}/marking-codes/import",
        headers=admin,
        json={"variantId": store.variants["shirt-black-M"], "codes": [code]},
    )
    assert imported.json()["created"] == 1
    item_id = (await client.get(f"{ADMIN}/orders/{order['id']}", headers=admin)).json()["marking"][0]["orderItemId"]
    assigned = await client.post(
        f"{ADMIN}/orders/{order['id']}/marking-codes", headers=admin, json={"orderItemId": item_id, "codes": [code]}
    )
    assert assigned.status_code == 200
    shipped = await client.post(f"{ADMIN}/orders/{order['id']}/transitions", headers=admin, json={"to": "shipped"})
    assert shipped.status_code == 200
    row = await session.scalar(select(MarkingCode).where(MarkingCode.code == code))
    assert row.status == "sold"
    public = await client.get(f"{PUBLIC}/orders/{order['id']}", headers={"X-Order-Token": order["orderToken"]})
    assert code not in public.text  # marking codes never leak into public APIs


async def test_order_export_and_dashboard(client, session, store):
    admin = await admin_headers(client, session)
    order, payment_id = await online_order(client, store)
    await send_webhook(client, payment_id)
    await place_order(client, draft([(store.variants["tee-black-M"], 1)]))
    summary = (await client.get(f"{ADMIN}/dashboard/summary", headers=admin)).json()
    assert summary["ordersCount"] == 2 and summary["paidOrders"] == 1 and summary["pendingProcessing"] == 2
    assert summary["revenue"] == [{"amount": order["total"]["amount"], "currency": "RUB"}]
    assert "revenue" in summary["definitions"] and summary["lowStock"]["total"] >= 1
    sales = (await client.get(f"{ADMIN}/analytics/sales", headers=admin)).json()
    assert sum(p["orders"] for p in sales["points"]) == 2
    export = await client.get(f"{ADMIN}/orders/export.csv", headers=admin)
    assert export.status_code == 200 and order["number"] in export.text
