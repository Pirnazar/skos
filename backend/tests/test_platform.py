"""Media, content, settings, compliance, security headers, OpenAPI, migrations."""

import io
import uuid

import asyncpg
from PIL import Image
from sqlalchemy import select

from app.integrations.storage import get_storage
from app.modules.admin.models import AuditLog
from app.modules.users.models import User
from tests.conftest import TEST_DATABASE_URL, _dsn, _ensure_database, run_alembic
from tests.factories import admin_headers, customer_tokens, draft, place_order

ADMIN = "/api/v1/admin"
PUBLIC = "/api/v1/public"


def png_bytes(size=(200, 300)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, (200, 180, 160)).save(buffer, format="PNG")
    return buffer.getvalue()


async def test_image_upload_validation_and_webp(client, session, store):
    admin = await admin_headers(client, session, "catalog_manager")
    url = f"{ADMIN}/products/{store.tee_id}/images"
    ok = await client.post(
        url, headers=admin, files={"file": ("a.png", png_bytes(), "image/png")}, data={"alt": "Фото"}
    )
    assert ok.status_code == 201, ok.text
    assert ok.json()["url"].endswith(".webp") and ok.json()["isPrimary"] is True
    keys = list(get_storage().objects)  # type: ignore[attr-defined]
    assert any(k.endswith("_thumb.webp") for k in keys)
    fake = await client.post(url, headers=admin, files={"file": ("x.png", b"<?php system($_GET[1]); ?>", "image/png")})
    assert fake.status_code == 422 and fake.json()["error"]["code"] == "invalid_image"
    mismatch = await client.post(url, headers=admin, files={"file": ("x.jpg", png_bytes(), "image/jpeg")})
    assert mismatch.json()["error"]["code"] == "mime_mismatch"
    svg = await client.post(url, headers=admin, files={"file": ("x.svg", b"<svg/>", "image/svg+xml")})
    assert svg.json()["error"]["code"] == "unsupported_media_type"
    product = await client.get(f"{PUBLIC}/products/futbolka-bazovaya")
    assert product.json()["images"][0]["url"].endswith(".webp")


async def test_home_block_order_is_atomic_and_visible_in_storefront(client, session, store):
    admin = await admin_headers(client, session)
    first = (await client.post(f"{ADMIN}/home-blocks", headers=admin, json={
        "type": "text", "title": "Первый", "sortOrder": 10,
    })).json()
    second = (await client.post(f"{ADMIN}/home-blocks", headers=admin, json={
        "type": "text", "title": "Второй", "sortOrder": 20,
    })).json()
    order = [second["id"], first["id"]]
    response = await client.put(f"{ADMIN}/home-blocks/order", headers=admin, json={"ids": order})
    assert response.status_code == 204
    home = (await client.get(f"{PUBLIC}/home")).json()
    assert [block["id"] for block in home["blocks"]] == order
    bad = await client.put(f"{ADMIN}/home-blocks/order", headers=admin, json={"ids": [first["id"]]})
    assert bad.status_code == 422
    duplicate = await client.put(f"{ADMIN}/home-blocks/order", headers=admin, json={"ids": [first["id"], first["id"]]})
    assert duplicate.status_code == 422
    home = (await client.get(f"{PUBLIC}/home")).json()
    assert [block["id"] for block in home["blocks"]] == order
    log = await session.scalar(select(AuditLog).where(AuditLog.action == "home_blocks.reorder"))
    assert log is not None
    forbidden = await client.put(f"{ADMIN}/home-blocks/order", json={"ids": order})
    assert forbidden.status_code == 401


async def test_content_and_settings(client, session, store):
    admin = await admin_headers(client, session)
    home = (await client.get(f"{PUBLIC}/home")).json()
    assert home["brand"]["slogan"] == "Хороший стиль должен быть доступен каждому"
    tk = (await client.get(f"{PUBLIC}/home", params={"locale": "tk"})).json()
    assert tk["brand"]["slogan"] != home["brand"]["slogan"]
    block = await client.post(
        f"{ADMIN}/home-blocks",
        headers=admin,
        json={"type": "product_carousel", "title": "Новинки", "settings": {"source": "new", "limit": 4}},
    )
    assert block.status_code == 201
    home = (await client.get(f"{PUBLIC}/home")).json()
    assert [p["slug"] for p in home["blocks"][0]["products"]] == ["futbolka-bazovaya"]
    page = await client.post(
        f"{ADMIN}/pages",
        headers=admin,
        json={
            "slug": "delivery",
            "title": "Доставка",
            "status": "published",
            "sections": [{"heading": "Сроки", "paragraphs": ["1–3 дня"]}],
        },
    )
    assert page.status_code == 201
    assert (await client.get(f"{PUBLIC}/pages/delivery")).json()["sections"][0]["heading"] == "Сроки"
    bad = await client.put(
        f"{ADMIN}/settings/socials", headers=admin, json={"links": [{"id": "vk", "url": "not-a-url"}]}
    )
    assert bad.status_code == 422
    good = await client.put(
        f"{ADMIN}/settings/contacts", headers=admin, json={"phone": "+7 800 000-00-00", "email": "hi@skos.example"}
    )
    assert good.status_code == 200
    settings = (await client.get(f"{PUBLIC}/settings")).json()
    assert settings["contacts"]["phone"] == "+7 800 000-00-00" and settings["seller"] is None  # seller not verified
    log = await session.scalar(select(AuditLog).where(AuditLog.action == "settings.update"))
    assert log is not None and "phone" in log.changes


async def test_markets_and_methods_availability(client, store):
    markets = (await client.get(f"{PUBLIC}/markets")).json()
    assert {m["code"] for m in markets} == {"RU", "TM"} and any(r["id"] == "msk" for r in markets[0]["regions"])
    shipping = {m["id"]: m for m in (await client.get(f"{PUBLIC}/shipping-methods")).json()}
    assert shipping["courier"]["isAvailable"] and not shipping["cdek"]["isAvailable"]
    payments = {m["id"]: m for m in (await client.get(f"{PUBLIC}/payment-methods")).json()}
    assert payments["online"]["isAvailable"] and not payments["yookassa"]["isAvailable"]


async def test_privacy_export_request_and_anonymization(client, session, store):
    buyer = await customer_tokens(client, "privacy@example.com")
    await client.post(
        "/api/v1/customer/addresses",
        headers=buyer["headers"],
        json={"country": "RU", "region": "msk", "city": "Москва", "addressLine": "ул. Ленина, 1"},
    )
    export = await client.get("/api/v1/customer/privacy/export", headers=buyer["headers"])
    assert export.json()["account"]["email"] == "privacy@example.com" and len(export.json()["addresses"]) == 1
    req = await client.post("/api/v1/customer/privacy/requests", headers=buyer["headers"], json={"type": "deletion"})
    assert req.status_code == 201 and req.json()["status"] == "received"

    admin = await admin_headers(client, session)
    listed = (await client.get(f"{ADMIN}/privacy-requests", headers=admin)).json()
    assert listed["total"] == 1
    me = (await client.get("/api/v1/customer/me", headers=buyer["headers"])).json()
    res = await client.post(
        f"{ADMIN}/customers/{me['id']}/anonymize", headers=admin, json={"includeOrders": True, "confirm": "ANONYMIZE"}
    )
    assert res.status_code == 200
    user = await session.get(User, uuid.UUID(me["id"]))
    await session.refresh(user)
    assert user.email.endswith("@anonymized.invalid") and user.status == "deleted" and user.password_hash is None
    assert (await client.get("/api/v1/customer/me", headers=buyer["headers"])).status_code == 401
    await client.patch(
        f"{ADMIN}/privacy-requests/{req.json()['id']}",
        headers=admin,
        json={"status": "completed", "resolution": "Данные обезличены"},
    )


async def test_marketing_consent_is_separate_and_opt_in(client, store):
    buyer = await customer_tokens(client)
    consents = {
        c["type"]: c["granted"]
        for c in (await client.get("/api/v1/customer/consents", headers=buyer["headers"])).json()
    }
    assert consents["personal_data"] is True and consents["marketing_email"] is False
    await client.put("/api/v1/customer/consents/marketing", headers=buyer["headers"], json={"granted": True})
    me = (await client.get("/api/v1/customer/me", headers=buyer["headers"])).json()
    assert me["marketingConsent"] is True
    await client.put("/api/v1/customer/consents/marketing", headers=buyer["headers"], json={"granted": False})
    assert (await client.get("/api/v1/customer/me", headers=buyer["headers"])).json()["marketingConsent"] is False


async def test_admin_pii_masking_and_access_log(client, session, store):
    await place_order(client, draft([(store.variants["tee-black-M"], 1)], email="secret.person@example.com"))
    catalog = await admin_headers(client, session, "order_manager")
    rows = (await client.get(f"{ADMIN}/orders", headers=catalog)).json()["items"]
    assert rows[0]["customerEmail"] == "secret.person@example.com"  # order_manager has customers.pii_read
    wh = await admin_headers(client, session, "warehouse_manager")
    rows = (await client.get(f"{ADMIN}/orders", headers=wh)).json()["items"]
    assert rows[0]["customerEmail"] == "s***@example.com" and "***" in rows[0]["customerPhone"]
    await client.get(f"{ADMIN}/orders/{rows[0]['id']}", headers=catalog)
    assert await session.scalar(select(AuditLog).where(AuditLog.action == "order.pii_view")) is not None


async def test_readiness_reports_blockers(client, session):
    admin = await admin_headers(client, session)
    r = (await client.get(f"{ADMIN}/compliance/readiness", headers=admin)).json()
    assert r["ready"] is False
    keys = {c["key"]: c["ok"] for c in r["checks"]}
    assert keys["seller_profile"] is False and keys["payments_provider"] is False and keys["marking"] is False
    integrations = (await client.get(f"{ADMIN}/integrations", headers=admin)).json()
    assert integrations["markingChestnyZnak"]["status"] == "not_connected"
    assert {p["code"]: p["status"] for p in integrations["payments"]}["yookassa"] == "requires_sandbox_verification"
    # Manual items are confirmed by a person with compliance.manage, not by catalog staff.
    body = {"paymentsSandboxVerified": True, "paymentsSandboxVerifiedBy": "Иванов И.И."}
    catalog = await admin_headers(client, session, "catalog_manager")
    assert (await client.put(f"{ADMIN}/settings/launch_checklist", headers=catalog, json=body)).status_code == 403
    assert (await client.put(f"{ADMIN}/settings/launch_checklist", headers=admin, json=body)).status_code == 200
    r = (await client.get(f"{ADMIN}/compliance/readiness", headers=admin)).json()
    assert {c["key"]: c["ok"] for c in r["checks"]}["payments_sandbox_verified"] is True


async def test_security_headers_body_limit_and_error_format(client):
    r = await client.get(f"{PUBLIC}/markets")
    assert r.headers["x-content-type-options"] == "nosniff" and r.headers["x-frame-options"] == "DENY"
    assert "x-request-id" in r.headers
    big = await client.post(
        f"{PUBLIC}/cart/validate", content=b"x" * 2_000_000, headers={"Content-Type": "application/json"}
    )
    assert big.status_code == 413 and big.json()["error"]["code"] == "payload_too_large"
    broken = await client.post(f"{PUBLIC}/cart/validate", content=b"{", headers={"Content-Type": "application/json"})
    assert broken.status_code == 400 and broken.json()["error"]["code"] == "invalid_json"
    missing = await client.get(f"{PUBLIC}/nope")
    assert missing.status_code == 404 and set(missing.json()["error"]) >= {"code", "message"}


async def test_openapi_schema_is_valid(client):
    r = await client.get("/api/v1/openapi.json")
    spec = r.json()
    assert spec["openapi"].startswith("3.")
    paths = spec["paths"]
    for path in (
        "/api/v1/public/products",
        "/api/v1/customer/checkout/submit",
        "/api/v1/admin/dashboard/summary",
        "/api/v1/admin/orders/{order_id}/transitions",
        "/api/v1/admin/inventory/adjustments",
    ):
        assert path in paths, path
    assert not any(p.startswith("/api/v1/storefront") for p in paths)  # aliases hidden


async def test_migrations_upgrade_downgrade_roundtrip():
    url = TEST_DATABASE_URL.rsplit("/", 1)[0] + "/skos_migrations_test"
    base, name = _dsn(url).rsplit("/", 1)
    conn = await asyncpg.connect(f"{base}/postgres")
    await conn.execute(f'DROP DATABASE IF EXISTS "{name}"')
    await conn.close()
    await _ensure_database(url)
    for args in (("upgrade", "head"), ("downgrade", "base"), ("upgrade", "head"), ("check",)):
        result = run_alembic(*args, database_url=url)
        assert result.returncode == 0, (args, result.stderr[-2000:])


async def test_rate_limit_per_ip_and_trusted_storefront_bff(client, monkeypatch):
    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), "rate_limit_enabled", True)
    monkeypatch.setattr(get_settings(), "storefront_api_key", "bff-key-0123456789")

    async def login(i: int, headers: dict | None = None) -> int:
        body = {"email": f"nobody{i}@example.com", "password": "wrong-password-1"}
        return (await client.post("/api/v1/customer/auth/login", json=body, headers=headers or {})).status_code

    direct = [await login(i) for i in range(21)]
    assert direct[:20] == [401] * 20 and direct[20] == 429  # one IP, many accounts

    # The BFF carries every shopper from one address: with a valid key it is not limited as a single client...
    bff = {"X-Storefront-Key": "bff-key-0123456789"}
    assert {await login(100 + i, bff) for i in range(25)} == {401}
    # ...and when it names the shopper, the limit applies to that shopper.
    named = [await login(200 + i, {**bff, "X-Client-IP": "203.0.113.7"}) for i in range(21)]
    assert named[20] == 429
    # A forged key is treated like any other direct client (already over the limit here).
    assert await login(300, {"X-Storefront-Key": "forged", "X-Client-IP": "198.51.100.1"}) == 429
