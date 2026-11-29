import asyncio

from tests.factories import admin_headers, draft, place_order

PUBLIC = "/api/v1/public"
ADMIN = "/api/v1/admin/promotions"


async def create_promo(client, headers, **overrides):
    body = {"code": "SALE10", "name": "Скидка", "kind": "percent", "value": 10, "perCustomerLimit": 1, **overrides}
    r = await client.post(ADMIN, headers=headers, json=body)
    assert r.status_code == 201, r.text
    return r.json()


async def test_percent_and_fixed_discount_server_side(client, session, store):
    admin = await admin_headers(client, session)
    await create_promo(client, admin)
    await create_promo(
        client,
        admin,
        code="MINUS1000",
        kind="fixed",
        value=100000,
        currency="RUB",
        minOrderAmount=300000,
        perCustomerLimit=None,
    )
    lines = [
        {"variantId": store.variants["tee-black-M"], "quantity": 1},
        {"variantId": store.variants["shirt-white-L"], "quantity": 1},
    ]
    p = await client.post(f"{PUBLIC}/checkout/preview", json={"lines": lines, "promoCode": "sale10"})
    assert p.json()["discount"]["amount"] == 70000 and p.json()["promo"]["status"] == "applied"
    assert p.json()["total"]["amount"] == 700000 - 70000
    p = await client.post(f"{PUBLIC}/checkout/preview", json={"lines": lines[:1], "promoCode": "MINUS1000"})
    assert p.json()["promo"]["status"] == "min_order_not_met" and p.json()["discount"] is None


async def test_fixed_discount_never_makes_total_negative(client, session, store):
    admin = await admin_headers(client, session)
    await create_promo(client, admin, code="HUGE", kind="fixed", value=99_999_900, currency="RUB")
    p = await client.post(
        f"{PUBLIC}/checkout/preview",
        json={
            "lines": [{"variantId": store.variants["tee-black-M"], "quantity": 1}],
            "promoCode": "HUGE",
            "shippingMethodId": "pickup",
        },
    )
    assert p.json()["discount"]["amount"] == 200000 and p.json()["total"]["amount"] == 0


async def test_category_scope(client, session, store):
    admin = await admin_headers(client, session)
    await create_promo(
        client, admin, code="SHIRTS", scope="categories", categoryIds=[str(store.category_ids["shirts"])], value=50
    )
    p = await client.post(
        f"{PUBLIC}/checkout/preview",
        json={
            "promoCode": "SHIRTS",
            "lines": [
                {"variantId": store.variants["tee-black-M"], "quantity": 1},
                {"variantId": store.variants["shirt-white-L"], "quantity": 1},
            ],
        },
    )
    assert p.json()["discount"]["amount"] == 250000
    discounted = {line["variantId"]: (line["discount"] or {}).get("amount") for line in p.json()["cart"]["lines"]}
    assert discounted[store.variants["shirt-white-L"]] == 250000 and discounted[store.variants["tee-black-M"]] is None


async def test_once_per_customer_and_order_snapshot(client, session, store):
    admin = await admin_headers(client, session)
    await create_promo(client, admin)
    first = await place_order(client, draft([(store.variants["tee-black-M"], 1)], promo="SALE10"))
    assert first.status_code == 201 and first.json()["discount"]["amount"] == 20000
    assert first.json()["items"][0]["discount"]["amount"] == 20000
    second = await place_order(client, draft([(store.variants["tee-black-M"], 1)], promo="SALE10"))
    assert second.status_code == 422 and second.json()["error"]["fieldErrors"] == {"promoCode": ["already_used"]}
    other = await place_order(
        client,
        draft([(store.variants["tee-black-M"], 1)], promo="SALE10", email="other@example.com", phone="+79990000000"),
    )
    assert other.status_code == 201


async def test_usage_limit_holds_under_concurrency(client, session, store):
    admin = await admin_headers(client, session)
    await create_promo(client, admin, code="ONLY2", usageLimit=2, perCustomerLimit=None)
    results = await asyncio.gather(
        *(
            place_order(
                client,
                draft(
                    [(store.variants["tee-black-M"], 1)],
                    promo="ONLY2",
                    email=f"u{i}@example.com",
                    phone=f"+7999555000{i}",
                ),
            )
            for i in range(5)
        )
    )
    codes = [r.status_code for r in results]
    assert codes.count(201) == 2, codes
    promos = (await client.get(ADMIN, headers=admin)).json()["items"]
    assert promos[0]["usageCount"] == 2


async def test_cancelled_order_releases_promo_usage(client, session, store):
    admin = await admin_headers(client, session)
    await create_promo(client, admin, usageLimit=1)
    order = (await place_order(client, draft([(store.variants["tee-black-M"], 1)], promo="SALE10"))).json()
    cancel = await client.post(f"{PUBLIC}/orders/{order['id']}/cancel", headers={"X-Order-Token": order["orderToken"]})
    assert cancel.json()["lifecycleStatus"] == "cancelled"
    again = await place_order(client, draft([(store.variants["tee-black-M"], 1)], promo="SALE10"))
    assert again.status_code == 201
