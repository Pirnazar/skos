from sqlalchemy import select

from app.modules.admin.models import AuditLog
from tests.factories import admin_headers

PUBLIC = "/api/v1/public"
ADMIN = "/api/v1/admin"


async def test_listing_contract_and_variants(client, store):
    r = await client.get(f"{PUBLIC}/products")
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 2  # draft product is not public
    tee = next(i for i in body["items"] if i["slug"] == "futbolka-bazovaya")
    assert {v["sku"] for v in tee["variants"]} == {"T-001-BLK-M", "T-001-BLK-L", "T-001-WHT-M"}
    v = next(v for v in tee["variants"] if v["sku"] == "T-001-BLK-M")
    assert v["price"] == {"amount": 200000, "currency": "RUB"} and v["available"] == 5
    assert {c["id"] for c in tee["colors"]} == {"black", "white"}
    assert all("group" in s for s in tee["sizes"])
    assert set(body["facets"]) == {"categories", "sizes", "colors", "materials", "price"}


async def test_market_currency_and_locale(client, store):
    r = await client.get(f"{PUBLIC}/products", params={"market": "TM", "locale": "tk"})
    items = {i["slug"]: i for i in r.json()["items"]}
    assert items["futbolka-bazovaya"]["variants"][0]["price"]["currency"] == "TMT"
    assert items["rubashka-lnyanaya"]["variants"][0]["price"] is None  # no TMT price → not sellable in TM
    assert items["futbolka-bazovaya"]["category"]["name"] == "Futbolkalar"


async def test_filters_apply_to_same_variant(client, store):
    # white + M exists but is out of stock → the size filter requires availability on the same variant
    r = await client.get(f"{PUBLIC}/products", params={"color": "white", "size": "M"})
    assert r.json()["total"] == 0
    r = await client.get(f"{PUBLIC}/products", params={"color": "white", "size": "L"})
    assert [i["slug"] for i in r.json()["items"]] == ["rubashka-lnyanaya"]
    r = await client.get(f"{PUBLIC}/products", params={"color": "black"})
    assert r.json()["total"] == 2
    colors = {f["value"]: f["count"] for f in r.json()["facets"]["colors"]}
    assert colors["white"] == 2  # facet ignores its own filter


async def test_price_category_sort_search_pagination(client, store):
    r = await client.get(f"{PUBLIC}/products", params={"price_min": 300000})
    assert [i["slug"] for i in r.json()["items"]] == ["rubashka-lnyanaya"]
    r = await client.get(f"{PUBLIC}/products", params={"category": "tees"})
    assert [i["slug"] for i in r.json()["items"]] == ["futbolka-bazovaya"]
    r = await client.get(f"{PUBLIC}/products", params={"sort": "price_desc"})
    assert [i["slug"] for i in r.json()["items"]] == ["rubashka-lnyanaya", "futbolka-bazovaya"]
    r = await client.get(f"{PUBLIC}/products", params={"page_size": 1, "page": 2, "sort": "price_asc"})
    assert r.json()["total"] == 2 and r.json()["items"][0]["slug"] == "rubashka-lnyanaya"
    r = await client.get(f"{PUBLIC}/products", params={"q": "рубашки"})  # stemming
    assert [i["slug"] for i in r.json()["items"]] == ["rubashka-lnyanaya"]
    r = await client.get(f"{PUBLIC}/products", params={"q": "T-001"})  # article
    assert [i["slug"] for i in r.json()["items"]] == ["futbolka-bazovaya"]
    r = await client.get(f"{PUBLIC}/products", params={"q": "лён"})  # material via derived keywords
    assert [i["slug"] for i in r.json()["items"]] == ["rubashka-lnyanaya"]
    r = await client.get(f"{PUBLIC}/products", params={"in_stock": "true", "new": "true"})
    assert [i["slug"] for i in r.json()["items"]] == ["futbolka-bazovaya"]


async def test_product_detail_related_and_storefront_alias(client, store):
    r = await client.get(f"{PUBLIC}/products/rubashka-lnyanaya")
    body = r.json()
    assert body["sku"] == "S-001" and body["material"] == {"id": "linen", "name": "Лён"}
    assert body["variants"][0]["compareAtPrice"]["amount"] == 600000
    assert (await client.get(f"{PUBLIC}/products/chernovik")).status_code == 404
    alias = await client.get("/api/v1/storefront/products/rubashka-lnyanaya")
    assert alias.json() == body
    related = await client.get(f"{PUBLIC}/products/{store.tee_id}/related")
    assert [p["slug"] for p in related.json()] == ["rubashka-lnyanaya"]


async def test_admin_product_lifecycle_and_audit(client, session, store):
    headers = await admin_headers(client, session, "catalog_manager")
    r = await client.post(
        f"{ADMIN}/products",
        headers=headers,
        json={
            "name": "Поло новое",
            "sku": "P-100",
            "categoryId": str(store.category_ids["tees"]),
            "prices": [{"currency": "RUB", "amount": 350000}],
            "variants": [{"colorCode": "black", "sizeCode": "M", "initialStock": 4}],
        },
    )
    assert r.status_code == 201, r.text
    product = r.json()
    assert product["status"] == "draft" and product["variants"][0]["onHand"] == 4

    dup = await client.post(
        f"{ADMIN}/products/{product['id']}/variants", headers=headers, json={"colorCode": "black", "sizeCode": "M"}
    )
    assert dup.status_code == 409
    gen = await client.post(
        f"{ADMIN}/products/{product['id']}/variants/generate",
        headers=headers,
        json={"colorCodes": ["black", "white"], "sizeCodes": ["M", "L"]},
    )
    assert len(gen.json()["variants"]) == 4

    patch = await client.patch(f"{ADMIN}/products/{product['id']}", headers=headers, json={"name": "Поло новое 2"})
    assert patch.json()["name"] == "Поло новое 2"
    log = await session.scalar(select(AuditLog).where(AuditLog.action == "product.update"))
    assert log.changes["name"] == {"from": "Поло новое", "to": "Поло новое 2"}

    pub = await client.post(f"{ADMIN}/products/{product['id']}/publish", headers=headers)
    assert pub.status_code == 200
    assert (await client.get(f"{PUBLIC}/products/{pub.json()['slug']}")).status_code == 200
    hide = await client.post(f"{ADMIN}/products/{product['id']}/hide", headers=headers)
    assert hide.json()["status"] == "hidden"
    assert (await client.get(f"{PUBLIC}/products/{pub.json()['slug']}")).status_code == 404


async def test_publish_requires_price_and_variants(client, session, store):
    headers = await admin_headers(client, session, "catalog_manager")
    r = await client.post(
        f"{ADMIN}/products",
        headers=headers,
        json={"name": "Без цены", "sku": "NP-1", "categoryId": str(store.category_ids["tees"])},
    )
    pub = await client.post(f"{ADMIN}/products/{r.json()['id']}/publish", headers=headers)
    assert pub.status_code == 409
    assert set(pub.json()["error"]["details"]["problems"]) == {"no_active_variants", "no_price"}


async def test_csv_export_import_roundtrip(client, session, store):
    headers = await admin_headers(client, session, "super_admin")
    export = await client.get(f"{ADMIN}/products/export.csv", headers=headers)
    assert export.status_code == 200 and "T-001-BLK-M" in export.text
    csv_body = (
        "product_sku,name,category_slug,variant_sku,color_code,size_code,price_rub,on_hand\n"
        "IMP-1,Импорт,tees,IMP-1-BLK-S,black,S,1990.50,7\n"
    )
    dry = await client.post(
        f"{ADMIN}/products/import",
        headers=headers,
        data={"dry_run": "true"},
        files={"file": ("p.csv", csv_body.encode(), "text/csv")},
    )
    assert dry.json()["productsCreated"] == 1 and dry.json()["dryRun"] is True
    listing = await client.get(f"{ADMIN}/products", headers=headers, params={"q": "IMP-1"})
    assert listing.json()["total"] == 0
    real = await client.post(
        f"{ADMIN}/products/import",
        headers=headers,
        data={"dry_run": "false"},
        files={"file": ("p.csv", csv_body.encode(), "text/csv")},
    )
    assert real.json()["errors"] == []
    item = (await client.get(f"{ADMIN}/products", headers=headers, params={"q": "IMP-1"})).json()["items"][0]
    assert item["price"]["amount"] == 199050 and item["totalAvailable"] == 7
