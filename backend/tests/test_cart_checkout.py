import asyncio
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select, update

from app.modules.compliance.models import CustomerConsent
from app.modules.inventory.models import Inventory, InventoryReservation
from app.modules.orders.models import Order
from tests.factories import customer_tokens, draft, place_order

PUBLIC = "/api/v1/public"
CUSTOMER = "/api/v1/customer"


async def stock(session, variant_id: str) -> tuple[int, int]:
    inv = await session.scalar(select(Inventory).where(Inventory.variant_id == uuid.UUID(variant_id)))
    await session.refresh(inv)
    return inv.on_hand, inv.reserved


async def test_validate_cart_statuses(client, store):
    lines = [
        {"variantId": store.variants["tee-black-L"], "quantity": 3},  # only 1 in stock
        {"variantId": store.variants["tee-white-M"], "quantity": 1},  # out of stock
        {"variantId": store.variants["draft-black-S"], "quantity": 1},  # unpublished product
        {"variantId": "not-a-uuid", "quantity": 1},
        {"variantId": store.variants["tee-black-M"], "quantity": 1},
        {"variantId": store.variants["tee-black-M"], "quantity": 1},  # duplicates are summed
    ]
    r = await client.post(f"{PUBLIC}/cart/validate", json={"lines": lines})
    body = r.json()
    statuses = {line["variantId"]: line["status"] for line in body["lines"]}
    assert statuses[store.variants["tee-black-L"]] == "quantity_adjusted"
    assert statuses[store.variants["tee-white-M"]] == "out_of_stock"
    assert statuses[store.variants["draft-black-S"]] == "not_found"
    assert statuses["not-a-uuid"] == "not_found"
    ok = next(line for line in body["lines"] if line["variantId"] == store.variants["tee-black-M"])
    assert ok["quantity"] == 2 and ok["lineTotal"] == {"amount": 400000, "currency": "RUB"}
    assert body["subtotal"]["amount"] == 400000 + 200000
    assert body["isCheckoutReady"] is False
    adjusted = next(line for line in body["lines"] if line["variantId"] == store.variants["tee-black-L"])
    assert {a["sizeId"] for a in adjusted["alternatives"]} == {"M"}


async def test_guest_server_cart_and_merge_on_login(client, store):
    created = await client.post(f"{CUSTOMER}/cart")
    token = created.json()["cartToken"]
    h = {"X-Cart-Token": token}
    r = await client.post(
        f"{CUSTOMER}/cart/items", headers=h, json={"variantId": store.variants["tee-black-M"], "quantity": 2}
    )
    assert r.json()["subtotal"]["amount"] == 400000 and r.json()["itemCount"] == 2
    r = await client.patch(f"{CUSTOMER}/cart/items/{store.variants['tee-black-M']}", headers=h, json={"quantity": 3})
    assert r.json()["lines"][0]["quantity"] == 3
    too_many = await client.post(
        f"{CUSTOMER}/cart/items", headers=h, json={"variantId": store.variants["tee-black-L"], "quantity": 2}
    )
    assert too_many.status_code == 409 and too_many.json()["error"]["details"]["available"] == 1
    assert (await client.get(f"{CUSTOMER}/cart", headers={"X-Cart-Token": "forged"})).status_code == 404

    customer = await customer_tokens(client)
    merged = await client.post(f"{CUSTOMER}/cart/merge", headers={**customer["headers"], **h})
    assert merged.json()["itemCount"] == 3
    assert (await client.get(f"{CUSTOMER}/cart", headers=h)).status_code == 404  # guest cart consumed
    r = await client.delete(f"{CUSTOMER}/cart/items/{store.variants['tee-black-M']}", headers=customer["headers"])
    assert r.json()["lines"] == []


async def test_guest_checkout_creates_order_snapshot_and_reservation(client, session, store):
    r = await place_order(client, draft([(store.variants["shirt-white-L"], 2)]))
    assert r.status_code == 201, r.text
    order = r.json()
    assert order["status"] == "pending_confirmation" and order["lifecycleStatus"] == "pending_confirmation"
    assert order["paymentStatus"] == "awaiting_on_delivery"
    assert order["subtotal"]["amount"] == 1_000_000 and order["shipping"]["amount"] == 0  # free from 10 000 ₽
    assert order["items"][0]["sku"] == "S-001-WHT-L" and order["items"][0]["colorName"] == "Белый"
    assert r.headers["x-order-token"] == order["orderToken"]
    assert await stock(session, store.variants["shirt-white-L"]) == (3, 2)
    consents = (
        await session.scalars(select(CustomerConsent).where(CustomerConsent.order_id == uuid.UUID(order["id"])))
    ).all()
    assert {c.consent_type for c in consents} == {"personal_data", "terms"}

    # snapshot survives catalog changes
    await client.get(f"{PUBLIC}/products/rubashka-lnyanaya")
    from tests.factories import admin_headers

    admin = await admin_headers(client, session)
    await client.patch(f"/api/v1/admin/products/{store.shirt_id}", headers=admin, json={"name": "Переименовано"})
    again = await client.get(f"{PUBLIC}/orders/{order['id']}", headers={"X-Order-Token": order["orderToken"]})
    assert again.json()["items"][0]["name"] == "Рубашка льняная"


async def test_checkout_validation_codes(client, store):
    body = draft([(store.variants["tee-black-M"], 1)], email="", phone="123")
    body["contact"]["firstName"] = ""
    body["address"]["postalCode"] = "12"
    body["consents"]["terms"] = False
    r = await place_order(client, body)
    assert r.status_code == 422
    errors = r.json()["error"]["fieldErrors"]
    assert errors["firstName"] == ["firstName"] and errors["phone"] == ["phone"]
    assert errors["email"] == ["emailRequired"] and errors["postalCode"] == ["postalCode"]
    assert errors["consentTerms"] == ["consentTerms"]
    unavailable = await place_order(client, draft([(store.variants["tee-black-M"], 1)], shipping="cdek"))
    assert unavailable.json()["error"]["fieldErrors"] == {"shippingMethodId": ["shipping"]}
    no_provider = await place_order(client, draft([(store.variants["tee-black-M"], 1)], payment="yookassa"))
    assert no_provider.json()["error"]["fieldErrors"] == {"paymentMethodId": ["payment"]}


async def test_client_cannot_set_prices(client, store):
    body = draft([(store.variants["tee-black-M"], 1)])
    body["lines"][0]["price"] = 1
    body["total"] = {"amount": 1, "currency": "RUB"}
    r = await place_order(client, body)
    assert r.json()["total"]["amount"] == 200000 + 30000


async def test_cart_changed_conflict(client, store):
    r = await place_order(client, draft([(store.variants["tee-black-L"], 2)]))
    assert r.status_code == 409 and r.json()["error"]["code"] == "cart_changed"
    assert r.json()["error"]["details"]["lines"][0]["status"] == "quantity_adjusted"


async def test_idempotency_key_required_and_replay(client, session, store):
    no_key = await client.post(f"{PUBLIC}/orders", json=draft([(store.variants["tee-black-M"], 1)]))
    assert no_key.status_code == 400 and no_key.json()["error"]["code"] == "idempotency_key_required"
    body = draft([(store.variants["tee-black-M"], 1)])
    first = await place_order(client, body, key="key-12345678")
    second = await place_order(client, body, key="key-12345678")
    assert first.status_code == 201 and second.status_code == 201
    assert first.json()["id"] == second.json()["id"] and second.headers["idempotent-replayed"] == "true"
    assert second.json()["orderToken"] == first.json()["orderToken"]
    assert await session.scalar(select(Order.id).where(Order.id != uuid.UUID(first.json()["id"]))) is None
    reused = await place_order(client, draft([(store.variants["tee-black-M"], 2)]), key="key-12345678")
    assert reused.status_code == 422 and reused.json()["error"]["code"] == "idempotency_key_reused"


async def test_concurrent_duplicate_submit_creates_one_order(client, session, store):
    body = draft([(store.variants["tee-black-M"], 1)])
    results = await asyncio.gather(*(place_order(client, body, key="same-key-abcdef") for _ in range(5)))
    assert {r.status_code for r in results} == {201}
    assert len({r.json()["id"] for r in results}) == 1
    assert len((await session.scalars(select(Order.id))).all()) == 1
    assert await stock(session, store.variants["tee-black-M"]) == (5, 1)


async def test_last_unit_cannot_be_sold_twice(client, session, store):
    # tee black L has exactly one unit; many buyers race for it
    attempts = [
        place_order(client, draft([(store.variants["tee-black-L"], 1)], phone=f"+7999123456{i}")) for i in range(6)
    ]
    results = await asyncio.gather(*attempts)
    codes = sorted(r.status_code for r in results)
    assert codes.count(201) == 1 and codes.count(409) == 5, codes
    assert await stock(session, store.variants["tee-black-L"]) == (1, 1)


async def test_reservation_expiry_releases_stock(client, session, store):
    r = await place_order(client, draft([(store.variants["shirt-black-M"], 2)], payment="online"))
    order = r.json()
    assert order["lifecycleStatus"] == "pending_payment" and order["payment"]["redirectUrl"]
    assert await stock(session, store.variants["shirt-black-M"]) == (2, 2)
    await session.execute(update(InventoryReservation).values(expires_at=datetime.now(UTC) - timedelta(minutes=1)))
    await session.commit()

    from app.modules.orders.service import expire_unpaid

    assert await expire_unpaid(session) == 1
    assert await stock(session, store.variants["shirt-black-M"]) == (2, 0)
    got = await client.get(f"{PUBLIC}/orders/{order['id']}", headers={"X-Order-Token": order["orderToken"]})
    assert got.json()["lifecycleStatus"] == "cancelled" and got.json()["paymentStatus"] == "cancelled"
    statuses = (await session.scalars(select(InventoryReservation.status))).all()
    assert statuses == ["expired"]


async def test_customer_checkout_from_server_cart(client, session, store):
    customer = await customer_tokens(client, "cart-buyer@example.com")
    h = customer["headers"]
    await client.post(
        f"{CUSTOMER}/cart/items", headers=h, json={"variantId": store.variants["tee-black-M"], "quantity": 2}
    )
    preview = await client.post(
        f"{CUSTOMER}/checkout/preview", headers=h, json={"shippingMethodId": "courier", "region": "msk"}
    )
    assert preview.json()["total"]["amount"] == 400000 + 30000 and preview.json()["shippingIsFinal"] is True
    body = draft([], email="cart-buyer@example.com")
    body.pop("lines")
    r = await client.post(f"{CUSTOMER}/checkout/submit", headers={**h, "Idempotency-Key": uuid.uuid4().hex}, json=body)
    assert r.status_code == 201 and r.json()["orderToken"] is None
    assert (await client.get(f"{CUSTOMER}/cart", headers=h)).json()["lines"] == []
    mine = await client.get(f"{CUSTOMER}/orders", headers=h)
    assert mine.json()["total"] == 1
    alias = await client.get("/api/v1/me/orders", headers=h)
    assert alias.json()[0]["number"] == r.json()["number"]
