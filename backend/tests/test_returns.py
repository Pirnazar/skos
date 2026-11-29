import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select, update

from app.integrations.payments.mock import MockProvider, sign
from app.modules.inventory.models import Inventory
from app.modules.orders.models import Order
from app.modules.payments.models import Refund
from tests.factories import admin_headers, customer_tokens, draft

ADMIN = "/api/v1/admin"
CUSTOMER = "/api/v1/customer"


async def delivered_paid_order(client, session, store, admin, buyer, qty=2):
    r = await client.post(
        f"{CUSTOMER}/checkout/submit",
        headers={**buyer["headers"], "Idempotency-Key": uuid.uuid4().hex},
        json=draft([(store.variants["shirt-white-L"], qty)], payment="online", email=buyer["email"]),
    )
    order = r.json()
    payment_id = order["payment"]["redirectUrl"].split("paymentId=")[1]
    body = MockProvider.simulate(payment_id, "succeeded")
    await client.post("/api/v1/webhooks/payments/mock", content=body, headers={"X-Mock-Signature": sign(body)})
    for target in ("processing", "packed", "shipped", "delivered"):
        res = await client.post(f"{ADMIN}/orders/{order['id']}/transitions", headers=admin, json={"to": target})
        assert res.status_code == 200, res.text
    return order


async def test_full_return_workflow_with_partial_refund(client, session, store):
    admin = await admin_headers(client, session)
    buyer = await customer_tokens(client)
    order = await delivered_paid_order(client, session, store, admin, buyer)
    item_id = (await client.get(f"{ADMIN}/orders/{order['id']}", headers=admin)).json()["marking"][0]["orderItemId"]

    req = await client.post(
        f"{CUSTOMER}/orders/{order['id']}/returns",
        headers=buyer["headers"],
        json={"reason": "size_mismatch", "comment": "Мал", "items": [{"orderItemId": item_id, "quantity": 1}]},
    )
    assert req.status_code == 201, req.text
    ret = req.json()
    too_many = await client.post(
        f"{CUSTOMER}/orders/{order['id']}/returns",
        headers=buyer["headers"],
        json={"reason": "other", "items": [{"orderItemId": item_id, "quantity": 2}]},
    )
    assert too_many.status_code == 422

    early = await client.post(f"{ADMIN}/returns/{ret['id']}/refund", headers=admin, json={})
    assert early.status_code == 409  # no money back before the goods are received
    await client.post(f"{ADMIN}/returns/{ret['id']}/approve", headers=admin, json={"comment": "Ок"})
    received = await client.post(
        f"{ADMIN}/returns/{ret['id']}/receive",
        headers=admin,
        json={"items": [{"returnItemId": ret["items"][0]["id"], "condition": "resellable"}]},
    )
    assert received.json()["status"] == "received"
    inv = await session.scalar(
        select(Inventory).where(Inventory.variant_id == uuid.UUID(store.variants["shirt-white-L"]))
    )
    await session.refresh(inv)
    assert inv.on_hand == 2  # 3 - 2 shipped + 1 restocked

    refunded = await client.post(f"{ADMIN}/returns/{ret['id']}/refund", headers=admin, json={})
    assert refunded.json()["status"] == "refunded" and refunded.json()["refundAmount"]["amount"] == 500000
    again = await client.post(f"{ADMIN}/returns/{ret['id']}/refund", headers=admin, json={})
    assert again.status_code == 200
    assert len((await session.scalars(select(Refund))).all()) == 1  # duplicate request → no second refund

    state = (await client.get(f"{CUSTOMER}/orders/{order['id']}", headers=buyer["headers"])).json()
    assert state["lifecycleStatus"] == "completed" and state["paymentStatus"] == "partially_refunded"
    assert state["fulfillmentStatus"] == "partially_returned"


async def test_return_window_and_rejection(client, session, store):
    admin = await admin_headers(client, session)
    buyer = await customer_tokens(client)
    order = await delivered_paid_order(client, session, store, admin, buyer, qty=1)
    item_id = (await client.get(f"{ADMIN}/orders/{order['id']}", headers=admin)).json()["marking"][0]["orderItemId"]
    req = await client.post(
        f"{CUSTOMER}/orders/{order['id']}/returns",
        headers=buyer["headers"],
        json={"reason": "changed_mind", "items": [{"orderItemId": item_id, "quantity": 1}]},
    )
    no_reason = await client.post(f"{ADMIN}/returns/{req.json()['id']}/reject", headers=admin, json={"comment": ""})
    assert no_reason.status_code == 422
    rejected = await client.post(
        f"{ADMIN}/returns/{req.json()['id']}/reject", headers=admin, json={"comment": "Следы носки"}
    )
    assert rejected.json()["status"] == "rejected"

    await session.execute(update(Order).values(delivered_at=datetime.now(UTC) - timedelta(days=30)))
    await session.commit()
    late = await client.post(
        f"{CUSTOMER}/orders/{order['id']}/returns",
        headers=buyer["headers"],
        json={"reason": "changed_mind", "items": [{"orderItemId": item_id, "quantity": 1}]},
    )
    assert late.status_code == 409 and late.json()["error"]["code"] == "return_window_expired"
