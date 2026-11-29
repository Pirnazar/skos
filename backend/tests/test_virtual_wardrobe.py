"""Virtual wardrobe: catalog roles, private uploads, consent, try-on lifecycle, idempotency, quotas, ownership,
looks, cart compatibility, admin settings/stats, retention and the FASHN adapter contract."""

from __future__ import annotations

import base64
import io
import json
import uuid
from datetime import timedelta

import httpx
import pytest
from PIL import Image
from sqlalchemy import func, select

from app.core.errors import ConflictError
from app.integrations.storage import get_storage
from app.modules.catalog import admin_service
from app.modules.catalog.admin_schemas import PriceIn, ProductCreate, VariantIn
from app.modules.catalog.models import Category, ProductImage, ProductStatus, ProductType
from app.modules.content.models import StoreSetting
from app.modules.media.service import store_image
from app.modules.wardrobe import service
from app.modules.wardrobe.models import TryOnAsset, TryOnJob, TryOnStatus
from app.modules.wardrobe.providers import FashnProvider, MockTryOnProvider, TryOnInput, set_provider_override
from app.modules.wardrobe.providers.fashn import build_run_payload
from app.modules.wardrobe.settings import SETTINGS_KEY, VirtualWardrobeSettings
from tests.factories import SEED, admin_headers, customer_tokens

API = "/api/v1"
PUBLIC = f"{API}/public/virtual-wardrobe"
CUSTOMER = f"{API}/customer/virtual-wardrobe"


def jpeg(width: int = 600, height: int = 900, *, exif: bool = False, fmt: str = "JPEG") -> bytes:
    image = Image.new("RGB", (width, height), (120, 110, 100))
    out = io.BytesIO()
    kwargs = {}
    if exif:
        data = Image.Exif()
        data[0x010F] = "SpyCam"  # Make
        data[0x0110] = "Model X"  # Model
        data[0x0132] = "2026:10:24 10:00:00"  # DateTime
        kwargs["exif"] = data.tobytes()
    image.save(out, format=fmt, **kwargs)
    return out.getvalue()


@pytest.fixture(autouse=True)
def fast_provider(monkeypatch):
    provider = MockTryOnProvider(running_polls=1)
    set_provider_override(provider)
    get_storage().private.clear()
    monkeypatch.setattr(service, "backoff", lambda: iter(lambda: 0.0, 1))
    yield provider
    set_provider_override(None)


async def configure(session, **overrides) -> VirtualWardrobeSettings:
    value = VirtualWardrobeSettings(**{"enabled": True, "provider": "mock", **overrides})
    row = await session.get(StoreSetting, SETTINGS_KEY)
    dumped = value.model_dump(mode="json", by_alias=True)
    if row is None:
        session.add(StoreSetting(key=SETTINGS_KEY, value=dumped, is_public=False))
    else:
        row.value = dumped
    await session.commit()
    return value


@pytest.fixture
async def wardrobe(session, store):
    """The test store + real (non-demo) photos for the tee and trousers; a demo-only shirt."""
    trousers_cat = Category(slug="trousers", name="Брюки")
    session.add_all([trousers_cat, ProductType(code="trousers", name="Брюки")])
    await session.flush()
    trousers = await admin_service.create_product(
        session,
        ProductCreate(
            name="Брюки классические",
            sku="TR-001",
            category_id=trousers_cat.id,
            product_type_code="trousers",
            prices=[PriceIn(currency="RUB", amount=400000)],
            variants=[VariantIn(color_code="black", size_code="M", initial_stock=4)],
        ),
        SEED,
    )
    await admin_service.set_status(session, trousers, ProductStatus.published, SEED)
    for product_id, demo in ((store.tee_id, False), (trousers.id, False), (store.shirt_id, True)):
        media = await store_image(session, jpeg(800, 1000), "image/jpeg", is_demo=demo)
        session.add(ProductImage(product_id=product_id, media_id=media.id, is_primary=True))
    await session.commit()
    await configure(session)
    await session.refresh(trousers, ["variants"])
    store.variants["trousers-black-M"] = str(trousers.variants[0].id)
    return store


async def customer(client):
    return (await customer_tokens(client))["headers"]


async def upload(client, headers, data: bytes | None = None, content_type: str = "image/jpeg"):
    return await client.post(
        f"{CUSTOMER}/assets", headers=headers, files={"file": ("me.jpg", data or jpeg(), content_type)}
    )


async def consent(client, headers, version: str = "2026-10-24"):
    return await client.post(f"{CUSTOMER}/consent", headers=headers, json={"termsVersion": version})


async def start(client, headers, asset_id: str, variant_id: str, key: str | None = None):
    return await client.post(
        f"{CUSTOMER}/try-ons",
        headers={**headers, "Idempotency-Key": key or uuid.uuid4().hex},
        json={"assetId": asset_id, "productVariantId": variant_id},
    )


async def ready(client, headers):
    """Customer with consent and an uploaded photo."""
    assert (await consent(client, headers)).status_code == 200
    r = await upload(client, headers)
    assert r.status_code == 201, r.text
    return r.json()


# ── Catalog & public settings ────────────────────────────────────────────────


async def test_catalog_uses_real_variants_and_roles(client, wardrobe):
    r = await client.get(f"{PUBLIC}/catalog", params={"market": "RU"})
    assert r.status_code == 200, r.text
    items = {i["name"]: i for i in r.json()["items"]}
    assert items["Футболка базовая"]["role"] == "tops"
    assert items["Брюки классические"]["role"] == "bottoms"
    # Live storefront data, not a copy: price and stock per variant.
    tee_variants = {v["id"]: v for v in items["Футболка базовая"]["variants"]}
    assert tee_variants[wardrobe.variants["tee-black-M"]]["available"] == 5
    assert tee_variants[wardrobe.variants["tee-black-M"]]["price"] == {"amount": 200000, "currency": "RUB"}
    # Demo illustration → outfit builder only, no AI try-on.
    assert items["Рубашка льняная"]["tryOnAvailable"] is False
    assert items["Рубашка льняная"]["tryOnUnavailableReason"] == "demo_image"
    assert "Черновик" not in items  # unpublished products are not offered

    bottoms = (await client.get(f"{PUBLIC}/catalog", params={"role": "bottoms"})).json()
    assert [i["name"] for i in bottoms["items"]] == ["Брюки классические"]
    by_id = (await client.get(f"{PUBLIC}/catalog", params={"ids": str(wardrobe.tee_id)})).json()
    assert [i["id"] for i in by_id["items"]] == [str(wardrobe.tee_id)]


async def test_public_settings_honest_unavailability(client, session, wardrobe):
    s = (await client.get(f"{PUBLIC}/settings")).json()
    assert s["tryOn"] == {"enabled": True, "available": True, "reason": None, "provider": "mock", "isDemo": True}
    assert s["acceptedTypes"] == ["image/jpeg", "image/png", "image/webp"]
    assert s["features"] == {"arMirror": False, "avatar3d": False}

    set_provider_override(None)  # real provider registry: FASHN without a key
    await configure(session, provider="fashn")
    s = (await client.get(f"{PUBLIC}/settings")).json()
    assert s["tryOn"]["available"] is False and s["tryOn"]["reason"] == "provider_not_configured"
    headers = await customer(client)
    asset = await ready(client, headers)
    r = await start(client, headers, asset["id"], wardrobe.variants["tee-black-M"])
    assert r.status_code == 503 and r.json()["error"]["code"] == "try_on_unavailable"
    # Outfit building keeps working without AI.
    assert (await client.get(f"{PUBLIC}/catalog")).status_code == 200

    await configure(session, enabled=False)
    assert (await client.get(f"{PUBLIC}/settings")).json()["tryOn"]["reason"] == "disabled"


# ── Uploads ──────────────────────────────────────────────────────────────────


async def test_upload_requires_auth_and_validates_files(client, session, wardrobe):
    assert (await upload(client, {})).status_code == 401
    headers = await customer(client)

    r = await upload(client, headers, b"GIF89a" + b"0" * 200, "image/gif")
    assert r.status_code == 422 and r.json()["error"]["code"] == "unsupported_media_type"
    r = await upload(client, headers, jpeg(fmt="PNG"), "image/jpeg")
    assert r.status_code == 422 and r.json()["error"]["code"] == "mime_mismatch"
    r = await upload(client, headers, b"not an image at all" * 20, "image/jpeg")
    assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_image"
    r = await upload(client, headers, jpeg(300, 200), "image/jpeg")
    assert r.status_code == 422 and r.json()["error"]["code"] == "photo_too_small"
    await configure(session, max_upload_bytes=256 * 1024)
    big = Image.effect_noise((1400, 1400), 100).convert("RGB")
    buffer = io.BytesIO()
    big.save(buffer, format="PNG")
    r = await upload(client, headers, buffer.getvalue(), "image/png")
    assert r.status_code == 422 and r.json()["error"]["code"] == "file_too_large"


async def test_upload_strips_metadata_keeps_proportions_and_is_private(client, session, wardrobe):
    headers = await customer(client)
    r = await upload(client, headers, jpeg(1200, 3000, exif=True))
    assert r.status_code == 201, r.text
    body = r.json()
    assert (body["width"], body["height"]) == (819, 2048)  # downscaled to 2048 on the long side, ratio kept
    asset = await session.get(TryOnAsset, uuid.UUID(body["id"]))
    stored = get_storage().private[asset.storage_key][0]
    assert asset.storage_key not in get_storage().objects  # never in the public bucket
    with Image.open(io.BytesIO(stored)) as image:
        assert not image.getexif()
        assert image.format == "JPEG"
    file = await client.get(f"{PUBLIC}/{body['url']}")
    assert file.status_code == 200 and file.headers["content-type"] == "image/jpeg"
    assert file.headers["cache-control"] == "private, no-store"


async def test_signed_links_reject_tampering_and_expiry(client, wardrobe):
    headers = await customer(client)
    body = (await upload(client, headers)).json()
    path, query = body["url"].split("?")
    params = dict(p.split("=") for p in query.split("&"))
    tampered = await client.get(f"{PUBLIC}/{path}", params={**params, "sig": "0" * 40})
    assert tampered.status_code == 403
    other = await client.get(f"{PUBLIC}/files/{uuid.uuid4()}", params=params)
    assert other.status_code == 403
    expired = service.signed_path(uuid.UUID(body["id"]), ttl=-10)
    assert (await client.get(f"{PUBLIC}/{expired}")).status_code == 403


# ── Consent & lifecycle ──────────────────────────────────────────────────────


async def test_try_on_requires_current_consent(client, session, wardrobe):
    headers = await customer(client)
    asset = (await upload(client, headers)).json()
    r = await start(client, headers, asset["id"], wardrobe.variants["tee-black-M"])
    assert r.status_code == 403 and r.json()["error"]["code"] == "consent_required"
    assert (await consent(client, headers, "1999-01-01")).status_code == 409
    assert (await consent(client, headers)).json()["granted"] is True
    # A new consent text invalidates the old consent.
    await configure(session, consent_version="2027-01-01")
    state = (await client.get(f"{CUSTOMER}/consent", headers=headers)).json()
    assert state == {**state, "granted": False, "termsVersion": "2026-10-24", "currentVersion": "2027-01-01"}
    r = await start(client, headers, asset["id"], wardrobe.variants["tee-black-M"])
    assert r.json()["error"]["code"] == "consent_required"


async def test_full_lifecycle_with_mock_provider(client, session, wardrobe):
    headers = await customer(client)
    asset = await ready(client, headers)
    r = await start(client, headers, asset["id"], wardrobe.variants["tee-black-M"])
    assert r.status_code == 202, r.text
    job = r.json()
    assert job["status"] == "pending" and job["role"] == "tops" and job["category"] == "tops"
    assert job["productId"] == str(wardrobe.tee_id) and job["isDemo"] is True
    await service.drain_inline()

    done = (await client.get(f"{CUSTOMER}/try-ons/{job['id']}", headers=headers)).json()
    assert done["status"] == "completed", done
    assert done["resultUrl"] and done["originalUrl"]
    image = await client.get(f"{PUBLIC}/{done['resultUrl']}")
    assert image.status_code == 200
    with Image.open(io.BytesIO(image.content)) as result:
        assert result.size == (600, 900)  # mock keeps the customer's proportions
    listing = (await client.get(f"{CUSTOMER}/try-ons", headers=headers)).json()
    assert listing["quota"] == {"limit": 5, "used": 1, "remaining": 4}


async def test_provider_failures_map_to_codes_and_refunds(client, session, wardrobe, fast_provider):
    headers = await customer(client)
    asset = await ready(client, headers)
    fast_provider.outcome = "failed:moderation_failed"
    job = (await start(client, headers, asset["id"], wardrobe.variants["tee-black-M"])).json()
    await service.drain_inline()
    failed = (await client.get(f"{CUSTOMER}/try-ons/{job['id']}", headers=headers)).json()
    assert (failed["status"], failed["errorCode"], failed["retryable"]) == ("failed", "moderation_failed", False)

    fast_provider.outcome = "submit_error:provider_out_of_credits"
    job = (await start(client, headers, asset["id"], wardrobe.variants["tee-black-M"])).json()
    await service.drain_inline()
    failed = (await client.get(f"{CUSTOMER}/try-ons/{job['id']}", headers=headers)).json()
    assert (failed["errorCode"], failed["retryable"]) == ("provider_out_of_credits", True)
    rows = {j.error_code: j.quota_refunded for j in (await session.scalars(select(TryOnJob))).all()}
    assert rows == {"moderation_failed": False, "provider_out_of_credits": True}


async def test_status_transitions_are_guarded():
    job = TryOnJob(status=TryOnStatus.completed.value)
    for to in (TryOnStatus.processing, TryOnStatus.pending, TryOnStatus.failed):
        with pytest.raises(ConflictError):
            service.transition(job, to)
    service.transition(job, TryOnStatus.deleted)
    with pytest.raises(ConflictError):
        service.transition(job, TryOnStatus.expired)
    job = TryOnJob(status=TryOnStatus.pending.value)
    with pytest.raises(ConflictError):
        service.transition(job, TryOnStatus.completed)  # must go through processing


async def test_runner_respects_concurrency_limit_and_timeout(client, session, wardrobe, monkeypatch):
    await configure(session, max_concurrent_jobs=1)
    headers = await customer(client)
    asset = await ready(client, headers)
    monkeypatch.setattr(service, "dispatch", lambda job_id: None)  # drive the runner by hand
    first = (await start(client, headers, asset["id"], wardrobe.variants["tee-black-M"])).json()
    second = (await start(client, headers, asset["id"], wardrobe.variants["trousers-black-M"])).json()
    blocker = await session.get(TryOnJob, uuid.UUID(first["id"]))
    blocker.status = TryOnStatus.processing.value
    blocker.started_at = service.now_utc()
    await session.commit()
    assert await service.run_job(session, uuid.UUID(second["id"])) == "deferred"
    assert (await session.get(TryOnJob, uuid.UUID(second["id"]), populate_existing=True)).status == "pending"

    # The stuck "processing" job has no provider ID → the runner resubmits once; then it times out.
    monkeypatch.setattr(service.get_settings(), "try_on_job_timeout_seconds", 0)
    assert await service.run_job(session, uuid.UUID(first["id"])) == "done"
    timed_out = await session.get(TryOnJob, uuid.UUID(first["id"]), populate_existing=True)
    assert (timed_out.status, timed_out.error_code, timed_out.quota_refunded) == ("failed", "timeout", True)


# ── Idempotency & quotas ─────────────────────────────────────────────────────


async def test_idempotent_start(client, session, wardrobe):
    headers = await customer(client)
    asset = await ready(client, headers)
    variant = wardrobe.variants["tee-black-M"]
    first = await start(client, headers, asset["id"], variant, key="key-0123456789")
    again = await start(client, headers, asset["id"], variant, key="key-0123456789")
    assert first.status_code == again.status_code == 202
    assert first.json()["id"] == again.json()["id"]
    assert again.headers["Idempotent-Replayed"] == "true"
    conflict = await start(client, headers, asset["id"], wardrobe.variants["trousers-black-M"], key="key-0123456789")
    assert conflict.status_code == 409 and conflict.json()["error"]["code"] == "idempotency_key_reused"
    no_key = await client.post(
        f"{CUSTOMER}/try-ons", headers=headers, json={"assetId": asset["id"], "productVariantId": variant}
    )
    assert no_key.status_code == 422 and no_key.json()["error"]["code"] == "idempotency_key_required"
    await service.drain_inline()
    assert await session.scalar(select(func.count()).select_from(TryOnJob)) == 1


async def test_daily_quota_and_refund(client, session, wardrobe, fast_provider):
    await configure(session, daily_try_on_limit=1)
    headers = await customer(client)
    asset = await ready(client, headers)
    fast_provider.outcome = "failed:provider_unavailable"
    await start(client, headers, asset["id"], wardrobe.variants["tee-black-M"])
    await service.drain_inline()
    fast_provider.outcome = "completed"
    ok = await start(client, headers, asset["id"], wardrobe.variants["tee-black-M"])  # refunded → allowed
    assert ok.status_code == 202
    await service.drain_inline()
    limited = await start(client, headers, asset["id"], wardrobe.variants["tee-black-M"])
    assert limited.status_code == 429 and limited.json()["error"]["code"] == "daily_limit_reached"

    await configure(session, global_daily_limit=1)
    other = await customer(client)
    other_asset = await ready(client, other)
    r = await start(client, other, other_asset["id"], wardrobe.variants["tee-black-M"])
    assert r.status_code == 429 and r.json()["error"]["code"] == "service_limit_reached"


async def test_disallowed_category_and_demo_garment(client, session, wardrobe):
    await configure(session, allowed_categories=["tops"])
    headers = await customer(client)
    asset = await ready(client, headers)
    r = await start(client, headers, asset["id"], wardrobe.variants["trousers-black-M"])
    assert r.status_code == 422 and r.json()["error"]["code"] == "category_not_supported"
    r = await start(client, headers, asset["id"], wardrobe.variants["shirt-white-L"])
    assert r.status_code == 422 and r.json()["error"]["code"] == "demo_image"
    r = await start(client, headers, asset["id"], wardrobe.variants["draft-black-S"])
    assert r.status_code == 404


# ── Ownership & deletion ─────────────────────────────────────────────────────


async def test_owner_only_access_and_deletion(client, session, wardrobe):
    owner = await customer(client)
    stranger = await customer(client)
    asset = await ready(client, owner)
    job = (await start(client, owner, asset["id"], wardrobe.variants["tee-black-M"])).json()
    await service.drain_inline()

    assert (await client.get(f"{CUSTOMER}/try-ons/{job['id']}", headers=stranger)).status_code == 404
    assert (await client.delete(f"{CUSTOMER}/try-ons/{job['id']}", headers=stranger)).status_code == 404
    assert (await client.delete(f"{CUSTOMER}/assets/{asset['id']}", headers=stranger)).status_code == 404
    r = await start(client, stranger, asset["id"], wardrobe.variants["tee-black-M"])
    assert r.status_code in (403, 404)  # no consent / not their photo — never someone else's image
    await consent(client, stranger)
    r = await start(client, stranger, asset["id"], wardrobe.variants["tee-black-M"])
    assert r.status_code == 404 and r.json()["error"]["code"] == "photo_not_found"

    record = await session.get(TryOnJob, uuid.UUID(job["id"]))
    result_key = (await session.get(TryOnAsset, record.result_asset_id)).storage_key
    assert (await client.delete(f"{CUSTOMER}/try-ons/{job['id']}", headers=owner)).status_code == 204
    assert result_key not in get_storage().private
    gone = (await client.get(f"{CUSTOMER}/try-ons/{job['id']}", headers=owner)).json()
    assert gone["status"] == "deleted" and gone["resultUrl"] is None

    assert (await client.delete(f"{CUSTOMER}/assets/{asset['id']}", headers=owner)).status_code == 204
    assert not get_storage().private
    assert await session.scalar(select(func.count()).select_from(TryOnAsset)) == 0


async def test_consent_withdrawal_erases_files(client, session, wardrobe):
    headers = await customer(client)
    asset = await ready(client, headers)
    await start(client, headers, asset["id"], wardrobe.variants["tee-black-M"])
    await service.drain_inline()
    assert get_storage().private
    assert (await client.delete(f"{CUSTOMER}/consent", headers=headers)).status_code == 200
    assert not get_storage().private
    assert (await client.get(f"{CUSTOMER}/consent", headers=headers)).json()["granted"] is False
    statuses = {j.status for j in (await session.scalars(select(TryOnJob))).all()}
    assert statuses == {"deleted"}


async def test_retention_expires_files(client, session, wardrobe):
    headers = await customer(client)
    asset = await ready(client, headers)
    job = (await start(client, headers, asset["id"], wardrobe.variants["tee-black-M"])).json()
    await service.drain_inline()
    stats = await service.expire_data(session, service.now_utc() + timedelta(days=4))
    assert (
        stats["try_on_jobs_expired"] == 1 and stats["try_on_files_deleted"] == 1
    )  # the original; the result goes with its job
    assert not get_storage().private
    expired = (await client.get(f"{CUSTOMER}/try-ons/{job['id']}", headers=headers)).json()
    assert expired["status"] == "expired" and expired["resultUrl"] is None and expired["originalUrl"] is None


# ── Looks & cart ─────────────────────────────────────────────────────────────


async def test_looks_crud_validation_and_cart(client, wardrobe):
    headers = await customer(client)
    tee, trousers = wardrobe.variants["tee-black-M"], wardrobe.variants["trousers-black-M"]
    body = {
        "name": "Офис",
        "items": [{"productVariantId": tee, "role": "tops"}, {"productVariantId": trousers, "role": "bottoms"}],
    }
    created = await client.post(f"{CUSTOMER}/looks", headers=headers, json=body)
    assert created.status_code == 201, created.text
    look = created.json()
    assert {i["role"] for i in look["items"]} == {"tops", "bottoms"} and look["previewUrl"] is None

    dup = {"name": "x", "items": [{"productVariantId": tee, "role": "tops"}, {"productVariantId": tee, "role": "tops"}]}
    assert (await client.post(f"{CUSTOMER}/looks", headers=headers, json=dup)).status_code == 422
    conflict = {
        "name": "x",
        "items": [{"productVariantId": tee, "role": "sets"}, {"productVariantId": tee, "role": "tops"}],
    }
    assert (await client.post(f"{CUSTOMER}/looks", headers=headers, json=conflict)).status_code == 422
    missing = {"name": "x", "items": [{"productVariantId": str(uuid.uuid4()), "role": "tops"}]}
    assert (await client.post(f"{CUSTOMER}/looks", headers=headers, json=missing)).json()["error"]["code"] == (
        "variant_not_found"
    )

    patched = await client.patch(f"{CUSTOMER}/looks/{look['id']}", headers=headers, json={"name": "Пятница"})
    assert patched.json()["name"] == "Пятница"
    stranger = await customer(client)
    assert (
        await client.patch(f"{CUSTOMER}/looks/{look['id']}", headers=stranger, json={"name": "x"})
    ).status_code == 404
    assert (await client.get(f"{CUSTOMER}/looks", headers=stranger)).json() == []

    # Saved variant IDs are the storefront's own: the cart validates them with live prices and stock.
    lines = [{"variantId": i["productVariantId"], "quantity": 1} for i in look["items"]]
    cart = await client.post(f"{API}/public/cart/validate", json={"lines": lines})
    assert cart.status_code == 200, cart.text
    assert {line["status"] for line in cart.json()["lines"]} == {"ok"}

    assert (await client.delete(f"{CUSTOMER}/looks/{look['id']}", headers=headers)).status_code == 204
    assert (await client.get(f"{CUSTOMER}/looks", headers=headers)).json() == []


async def test_guest_looks_import_is_idempotent(client, wardrobe):
    headers = await customer(client)
    tee = wardrobe.variants["tee-black-M"]
    payload = {
        "looks": [
            {"name": "Гость 1", "clientRef": "local-1", "items": [{"productVariantId": tee, "role": "tops"}]},
            {
                "name": "Гость 2",
                "clientRef": "local-2",
                "items": [
                    {"productVariantId": tee, "role": "tops"},
                    {"productVariantId": str(uuid.uuid4()), "role": "bottoms"},  # sold out since → dropped
                ],
            },
            {
                "name": "Пусто",
                "clientRef": "local-3",
                "items": [{"productVariantId": str(uuid.uuid4()), "role": "tops"}],
            },
        ]
    }
    first = (await client.post(f"{CUSTOMER}/looks/import", headers=headers, json=payload)).json()
    again = (await client.post(f"{CUSTOMER}/looks/import", headers=headers, json=payload)).json()
    assert [look["clientRef"] for look in first] == ["local-1", "local-2"]
    assert [look["id"] for look in first] == [look["id"] for look in again]
    assert len(first[1]["items"]) == 1
    assert len((await client.get(f"{CUSTOMER}/looks", headers=headers)).json()) == 2


async def test_look_preview_from_own_result(client, wardrobe):
    headers = await customer(client)
    asset = await ready(client, headers)
    job = (await start(client, headers, asset["id"], wardrobe.variants["tee-black-M"])).json()
    await service.drain_inline()
    body = {
        "name": "С превью",
        "previewTryOnId": job["id"],
        "items": [{"productVariantId": wardrobe.variants["tee-black-M"], "role": "tops"}],
    }
    look = (await client.post(f"{CUSTOMER}/looks", headers=headers, json=body)).json()
    assert look["previewUrl"].startswith("files/")
    stranger = await customer(client)
    r = await client.post(f"{CUSTOMER}/looks", headers=stranger, json=body)
    assert r.status_code == 422 and r.json()["error"]["code"] == "preview_unavailable"


# ── Admin ────────────────────────────────────────────────────────────────────


async def test_admin_settings_and_stats(client, session, wardrobe):
    buyer = await customer(client)
    assert (await client.get(f"{API}/admin/virtual-wardrobe/settings", headers=buyer)).status_code == 401
    viewer = await admin_headers(client, session, "catalog_manager")
    assert (await client.get(f"{API}/admin/virtual-wardrobe/stats", headers=viewer)).status_code == 403
    assert (await client.get(f"{API}/admin/virtual-wardrobe/settings", headers=viewer)).status_code == 403

    admin = await admin_headers(client, session)
    current = (await client.get(f"{API}/admin/virtual-wardrobe/settings", headers=admin)).json()
    assert current["providerConfigured"] is False and current["storageConfigured"] is True
    assert "fashnApiKey" not in json.dumps(current)
    bad = await client.put(
        f"{API}/admin/virtual-wardrobe/settings", headers=admin, json={**current, "maxConcurrentJobs": 0}
    )
    assert bad.status_code == 422
    saved = await client.put(
        f"{API}/admin/virtual-wardrobe/settings", headers=admin, json={**current, "dailyTryOnLimit": 7}
    )
    assert saved.status_code == 200 and saved.json()["dailyTryOnLimit"] == 7
    assert (await client.get(f"{PUBLIC}/settings")).json()["dailyTryOnLimit"] == 7

    asset = await ready(client, buyer)
    await start(client, buyer, asset["id"], wardrobe.variants["tee-black-M"])
    await service.drain_inline()
    stats = (await client.get(f"{API}/admin/virtual-wardrobe/stats", headers=admin)).json()
    assert stats["jobsTotal"] == 1 and stats["byStatus"] == {"completed": 1} and stats["uniqueUsers"] == 1
    assert stats["successRate"] == 1.0
    assert "url" not in json.dumps(stats).lower()  # aggregates only, no links to customer photos


# ── FASHN adapter contract ───────────────────────────────────────────────────


def _input(role: str = "outerwear", model: str = "tryon-v1.6") -> TryOnInput:
    from app.modules.wardrobe.settings import provider_category

    return TryOnInput(
        model_image=b"person",
        garment_image=b"garment",
        role=role,
        category=provider_category(role, model),
        model_name=model,
        mode="balanced",
        resolution="1k",
    )


def test_fashn_payload_schemas_are_not_mixed():
    v16 = build_run_payload(_input())
    assert v16["model_name"] == "tryon-v1.6"
    assert set(v16["inputs"]) == {
        "model_image",
        "garment_image",
        "category",
        "mode",
        "garment_photo_type",
        "num_samples",
        "output_format",
        "return_base64",
    }
    assert v16["inputs"]["category"] == "tops"  # v1.6 has no "outerwear"
    assert v16["inputs"]["model_image"].startswith("data:image/jpeg;base64,")
    assert v16["inputs"]["output_format"] == "jpeg" and v16["inputs"]["return_base64"] is True
    assert build_run_payload(_input("sets"))["inputs"]["category"] == "auto"
    assert build_run_payload(_input("bottoms"))["inputs"]["category"] == "bottoms"

    maximum = build_run_payload(_input(model="tryon-max"))
    assert maximum["model_name"] == "tryon-max"
    assert set(maximum["inputs"]) == {
        "product_image",
        "model_image",
        "generation_mode",
        "resolution",
        "num_images",
        "output_format",
        "return_base64",
    }


async def test_fashn_status_mapping_and_errors():
    result = io.BytesIO()
    Image.new("RGB", (64, 96)).save(result, format="JPEG")
    encoded = "data:image/jpeg;base64," + base64.b64encode(result.getvalue()).decode()
    responses = {
        "/v1/status/queued": (200, {"id": "queued", "status": "in_queue", "error": None}),
        "/v1/status/done": (200, {"id": "done", "status": "completed", "output": [encoded], "error": None}),
        "/v1/status/pose": (
            200,
            {"id": "pose", "status": "failed", "error": {"name": "PoseError", "message": "no pose"}},
        ),
    }
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if request.url.path == "/v1/run":
            return httpx.Response(200, json={"id": "abc123", "error": None})
        status, body = responses[request.url.path]
        return httpx.Response(status, json=body, headers={"x-fashn-credits-used": "1"})

    provider = FashnProvider(
        api_key="test-key", base_url="https://api.fashn.ai/v1", transport=httpx.MockTransport(handler)
    )
    assert await provider.submit(_input("tops")) == "abc123"
    assert seen[0].method == "POST" and seen[0].headers["authorization"] == "Bearer test-key"
    assert (await provider.status("queued")).state == "running"
    done = await provider.status("done")
    assert done.state == "completed" and done.image == result.getvalue() and done.credits_used == 1
    assert seen[-1].method == "GET" and seen[-1].url.path == "/v1/status/done"
    pose = await provider.status("pose")
    assert (pose.state, pose.error_code) == ("failed", "pose_not_detected")

    def out_of_credits(request: httpx.Request) -> httpx.Response:
        return httpx.Response(429, json={"error": "OutOfCredits", "message": "no credits"})

    from app.modules.wardrobe.providers import ProviderError

    broke = FashnProvider(
        api_key="k", base_url="https://api.fashn.ai/v1", transport=httpx.MockTransport(out_of_credits)
    )
    with pytest.raises(ProviderError) as excinfo:
        await broke.submit(_input("tops"))
    assert excinfo.value.code == "provider_out_of_credits" and not excinfo.value.retryable

    def unauthorized(request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"error": "UnauthorizedAccess"})

    denied = FashnProvider(api_key="k", base_url="https://api.fashn.ai/v1", transport=httpx.MockTransport(unauthorized))
    with pytest.raises(ProviderError) as excinfo:
        await denied.submit(_input("tops"))
    assert excinfo.value.code == "provider_not_configured"
    assert FashnProvider(api_key="").unavailable_reason() == "provider_not_configured"
