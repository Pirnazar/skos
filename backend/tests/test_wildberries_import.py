import json

import pytest
from PIL import Image
from sqlalchemy import func, select

from app.db.session import get_sessionmaker
from app.modules.catalog.models import Product, ProductImage, ProductStatus, ProductVariant
from app.modules.inventory.models import Inventory, InventoryMovement
from scripts.fetch_wildberries import cdn_base
from scripts.import_wildberries import import_rows
from scripts.sync_wildberries_stock import sync_stock


@pytest.fixture
def snapshot(tmp_path):
    (tmp_path / "cards").mkdir()
    (tmp_path / "photos").mkdir()
    source = {
        "id": 34794555,
        "brandId": 312246020,
        "subjectId": 184,
        "name": "Рубашка",
        "colors": [{"id": 16777215, "name": "белый"}],
        "feedbacks": 5000,
        "totalQuantity": 123,
        "sizes": [
            {"name": "46", "origName": "M", "optionId": 1, "price": {"product": 265900, "basic": 699000}},
            {"name": "48", "origName": "L", "optionId": 2, "price": {"product": 275900, "basic": 699000}},
        ],
    }
    (tmp_path / "catalog.json").write_text(
        json.dumps(
            {
                "brandId": 312246020,
                "capturedAt": "2026-10-10T10:00:00Z",
                "products": [source],
            }
        ),
        encoding="utf-8",
    )
    card = {
        "nm_id": 34794555,
        "imt_name": "Рубашка из хлопка",
        "selling": {"brand_name": "SKOS"},
        "description": "Реальное описание",
        "options": [{"name": "Состав", "value": "хлопок 100%"}],
    }
    (tmp_path / "cards" / "34794555.json").write_text(json.dumps(card), encoding="utf-8")
    Image.new("RGB", (60, 80), "white").save(tmp_path / "photos" / "34794555-1.webp")
    return tmp_path


async def test_import_is_idempotent_and_does_not_import_marketplace_stock(snapshot):
    plan = await import_rows(snapshot, apply=False, hide_demo=True)
    assert plan["wouldCreate"] == 1
    async with get_sessionmaker()() as session:
        assert await session.scalar(select(func.count()).select_from(Product)) == 0
    report = await import_rows(snapshot, apply=True, hide_demo=True)
    assert report["created"] == report["photos"] == 1
    async with get_sessionmaker()() as session:
        product = await session.scalar(select(Product))
        assert product.category.slug == "shirts"
        assert product.composition == "хлопок 100%" and not product.is_demo
        assert product.status == ProductStatus.published
        assert {p.currency for p in product.prices} == {"RUB"}
        assert product.prices[0].amount == 265900  # kopeks, no invented wallet discount or TMT conversion
        assert sorted(v.prices[0].amount for v in product.variants) == [265900, 275900]
        assert product.attributes["wildberries"]["marketplaceQuantity"] == 123
        assert (await session.scalar(select(func.coalesce(func.sum(Inventory.on_hand), 0)))) == 0
        product.name = "Merchant edited title"
        product.prices[0].amount = 300000
        await session.commit()
    second = await import_rows(snapshot, apply=True, hide_demo=True)
    assert second["created"] == second["photos"] == 0 and second["skipped"] == 1
    async with get_sessionmaker()() as session:
        assert await session.scalar(select(func.count()).select_from(ProductVariant)) == 2
        assert await session.scalar(select(func.count()).select_from(ProductImage)) == 1
        product = await session.scalar(select(Product))
        assert product.name == "Merchant edited title" and product.prices[0].amount == 300000


async def test_invalid_snapshot_cannot_hide_existing_products(snapshot, store):
    async with get_sessionmaker()() as session:
        product = await session.get(Product, store.tee_id)
        product.is_demo = True
        await session.commit()
    path = snapshot / "cards" / "34794555.json"
    card = json.loads(path.read_text())
    card["selling"]["brand_name"] = "Other brand"
    path.write_text(json.dumps(card))
    with pytest.raises(ValueError, match="Brand mismatch"):
        await import_rows(snapshot, apply=True, hide_demo=True)
    async with get_sessionmaker()() as session:
        product = await session.get(Product, store.tee_id)
        assert product.status == ProductStatus.published
        assert await session.scalar(select(Product.id).where(Product.sku == "WB-34794555")) is None


def test_cdn_routes_respect_boundaries():
    routes = [{"min": 0, "max": 143, "shard": "01"}, {"min": 144, "max": 287, "shard": "02"}]
    assert cdn_base(14399999, routes).startswith("https://basket-01.wbcontent.net/vol143/")
    assert cdn_base(14400000, routes).startswith("https://basket-02.wbcontent.net/vol144/")


def stock_file(snapshot, *, quantity=7):
    path = snapshot / "stock.json"
    path.write_text(
        json.dumps(
            {
                "brandId": 312246020,
                "source": "https://www.wildberries.ru/__internal/u-card/cards/v4/detail",
                "capturedAt": "2026-10-10T11:00:00Z",
                "products": [
                    {
                        "id": 34794555,
                        "brandId": 312246020,
                        "sizes": [
                            {
                                "optionId": 1,
                                "stocks": [{"warehouse": 1, "quantity": quantity}, {"warehouse": 2, "quantity": 3}],
                            },
                            {"optionId": 2, "stocks": []},
                            {"optionId": 3, "stocks": []},
                        ],
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    return path


async def test_stock_size_quantities_dry_run_and_repeated_snapshot(snapshot):
    await import_rows(snapshot, apply=True, hide_demo=False)
    path = stock_file(snapshot)
    plan = await sync_stock(path, apply=False)
    assert plan["quantity"] == 10 and plan["variants"] == 2 and plan["changed"] == 1
    async with get_sessionmaker()() as session:
        assert await session.scalar(select(func.coalesce(func.sum(Inventory.on_hand), 0))) == 0
    report = await sync_stock(path, apply=True)
    assert report["quantity"] == 10 and report["products"] == 1
    async with get_sessionmaker()() as session:
        inv = await session.scalar(select(Inventory))
        assert inv.on_hand == 10 and inv.reserved == 0
        assert await session.scalar(select(func.count()).select_from(InventoryMovement)) == 1
        product = await session.scalar(select(Product))
        assert product.attributes["wildberries"]["localStockImported"] is True
        inv.on_hand = 9  # a sale/manual adjustment after import must not be replenished by a rerun
        await session.commit()
    repeat = await sync_stock(path, apply=True)
    assert repeat["changed"] == 0 and repeat["skippedProducts"] == 1
    async with get_sessionmaker()() as session:
        assert await session.scalar(select(Inventory.on_hand)) == 9


async def test_invalid_stock_does_not_mutate_inventory(snapshot):
    await import_rows(snapshot, apply=True, hide_demo=False)
    with pytest.raises(ValueError, match="quantity"):
        await sync_stock(stock_file(snapshot, quantity=-1), apply=True)
    async with get_sessionmaker()() as session:
        assert await session.scalar(select(func.count()).select_from(Inventory)) == 0


async def test_stock_import_preserves_reservations(snapshot):
    await import_rows(snapshot, apply=True, hide_demo=False)
    path = stock_file(snapshot)
    await sync_stock(path, apply=True)
    async with get_sessionmaker()() as session:
        inv = await session.scalar(select(Inventory))
        inv.reserved = 4
        await session.commit()
    data = json.loads(path.read_text())
    data["capturedAt"] = "2026-10-10T12:00:00Z"
    data["products"][0]["sizes"][0]["stocks"] = [{"warehouse": 1, "quantity": 2}]
    path.write_text(json.dumps(data), encoding="utf-8")
    with pytest.raises(ValueError, match="reservations"):
        await sync_stock(path, apply=True)
    async with get_sessionmaker()() as session:
        inv = await session.scalar(select(Inventory))
        assert inv.on_hand == 10 and inv.reserved == 4
        product = await session.scalar(select(Product))
        assert product.attributes["wildberries"]["stockCapturedAt"] == "2026-10-10T11:00:00Z"
