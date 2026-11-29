"""End-to-end smoke test against a running stack: `python -m scripts.smoke_test [base_url]`.

Walks the main storefront flow (catalog → cart validation → guest checkout → idempotent replay →
order lookup by token → online payment via the mock provider, if enabled) and prints a short report.
"""

from __future__ import annotations

import os
import sys
import uuid

import httpx

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000").rstrip("/") + "/api/v1"


def fetch_image(url: str) -> int:
    """Public media URLs point at the host-mapped MinIO port; inside the API container use the internal endpoint."""
    try:
        return httpx.get(url).status_code
    except httpx.ConnectError:
        public, internal = os.environ.get("MEDIA_PUBLIC_BASE_URL", ""), os.environ.get("S3_ENDPOINT_URL", "")
        if not (public and internal and url.startswith(public)):
            raise
        bucket = os.environ.get("S3_BUCKET", "skos-media")
        return httpx.get(f"{internal.rstrip('/')}/{bucket}{url[len(public.rstrip('/')) :]}").status_code


def check(label: str, condition: bool, extra: str = "") -> None:
    print(f"[{'OK' if condition else 'FAIL'}] {label} {extra}")
    if not condition:
        raise SystemExit(1)


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[attr-defined]  # Windows consoles default to cp1251
    c = httpx.Client(base_url=BASE, timeout=20)
    for q in ("рубашки", "лён", "поло"):
        r = c.get("/public/search", params={"q": q}).json()
        check(f"search '{q}'", r["total"] > 0, f"→ {r['total']}: {[p['name'] for p in r['products']][:3]}")
    products = c.get("/public/products", params={"in_stock": "true", "page_size": 50}).json()["items"]
    image = products[0]["images"][0]["url"]
    check("image served from object storage", fetch_image(image) == 200, image)
    variant = next(v for p in products for v in p["variants"] if v["available"] >= 2 and v["price"])
    lines = [{"variantId": variant["id"], "quantity": 1}]
    v = c.post("/public/cart/validate", json={"lines": lines}).json()
    check("cart validate", v["isCheckoutReady"], f"subtotal={v['subtotal']}")
    methods = {m["id"]: m for m in c.get("/public/payment-methods").json()}
    pay = "online" if methods.get("online", {}).get("isAvailable") else "card_on_delivery"
    draft = {
        "lines": lines,
        "contact": {"firstName": "Смоук", "lastName": "Тест", "phone": "+79990001122", "email": "smoke@example.com"},
        "address": {
            "country": "RU",
            "region": "msk",
            "city": "Москва",
            "addressLine": "ул. Тестовая, 1",
            "postalCode": "101000",
        },
        "shippingMethodId": "courier",
        "paymentMethodId": pay,
        "comment": "",
        "consents": {"personalData": True, "terms": True, "marketing": False},
    }
    key = str(uuid.uuid4())
    r1 = c.post("/public/orders", json=draft, headers={"Idempotency-Key": key})
    check("guest order created", r1.status_code == 201, f"{r1.status_code} {r1.json().get('number')}")
    r2 = c.post("/public/orders", json=draft, headers={"Idempotency-Key": key})
    check("idempotent replay returns same order", r2.json()["id"] == r1.json()["id"])
    order, token = r1.json(), r1.headers.get("x-order-token")
    check("order hidden without token", c.get(f"/public/orders/{order['id']}").status_code == 404)
    got = c.get(f"/public/orders/{order['id']}", headers={"X-Order-Token": token}).json()
    check("order visible with token", got["number"] == order["number"], got["lifecycleStatus"])
    if pay == "online" and order["payment"]["redirectUrl"]:
        payment_id = order["payment"]["redirectUrl"].split("paymentId=")[1]
        res = c.post(f"/dev/mock-payments/{payment_id}/succeeded").json()
        paid = c.get(f"/public/orders/{order['id']}", headers={"X-Order-Token": token}).json()
        check("mock webhook → paid", paid["paymentStatus"] == "paid", f"{res} → {paid['lifecycleStatus']}")
    print("Smoke test passed.")


if __name__ == "__main__":
    main()
