"""Import a verified WB snapshot into the store, without inventing local inventory.

Usage: python -m scripts.import_wildberries --apply --hide-demo
Without --apply, validate inputs and print the plan. Repeated imports skip existing
WB articles, preserving merchant edits, prices, and local stock.
"""

from __future__ import annotations

import argparse
import asyncio
import json
from pathlib import Path

from sqlalchemy import select

from app.core.text import slugify
from app.db.session import dispose_engine, get_sessionmaker
from app.modules.admin.audit import Actor
from app.modules.catalog import admin_service
from app.modules.catalog.admin_schemas import PriceIn, ProductCreate, VariantIn
from app.modules.catalog.models import (
    Category,
    Collection,
    Color,
    Material,
    Product,
    ProductStatus,
    ProductType,
    Size,
    SizeGuide,
)
from app.modules.media.service import process_image, store_image

DATA = Path(__file__).resolve().parents[1] / "data" / "wildberries"
ACTOR = Actor(user_id=None, email="import@wildberries")
SUBJECTS = {
    11: ("trousers", "Брюки и джинсы", "trousers", "Брюки"),
    82: ("accessories", "Аксессуары", "beanie", "Шапка"),
    163: ("knitwear", "Трикотаж", "jumper", "Свитер"),
    177: ("suits", "Костюмы и пиджаки", "suit", "Костюм"),
    184: ("shirts", "Рубашки", "shirt", "Рубашка"),
    192: ("polo", "Поло и футболки", "tee", "Футболка"),
    4853: ("sportswear", "Спортивные костюмы", "tracksuit", "Спортивный костюм"),
}


def read_rows(data_dir: Path) -> tuple[dict, list[tuple[dict, dict, list[Path]]]]:
    snapshot = json.loads((data_dir / "catalog.json").read_text(encoding="utf-8"))
    if snapshot.get("brandId") != 312246020:
        raise ValueError("Expected SKOS brand 312246020")
    rows = []
    seen = set()
    for source in snapshot["products"]:
        article = source["id"]
        if not isinstance(article, int) or article <= 0 or article in seen:
            raise ValueError(f"Invalid or duplicate article: {article}")
        seen.add(article)
        card = json.loads((data_dir / "cards" / f"{article}.json").read_text(encoding="utf-8"))
        if source.get("brandId") != 312246020 or card.get("nm_id") != article:
            raise ValueError(f"Article mismatch: {article}")
        if card.get("selling", {}).get("brand_name") != "SKOS":
            raise ValueError(f"Brand mismatch: {article}")
        if source["subjectId"] not in SUBJECTS:
            raise ValueError(f"Unsupported subject: {source['subjectId']}")
        prices = [s["price"]["product"] for s in source["sizes"] if s.get("price")]
        if not prices or min(prices) <= 0 or not source["colors"]:
            raise ValueError(f"Missing price/color: {article}")
        photos = sorted((data_dir / "photos").glob(f"{article}-*.webp"), key=lambda p: int(p.stem.split("-")[1]))
        if not photos:
            raise ValueError(f"Missing photos: {article}")
        for photo in photos:
            process_image(photo.read_bytes(), "image/webp")
        rows.append((source, card, photos))
    return snapshot, rows


def option(card: dict, name: str) -> str | None:
    return next((o["value"] for o in card.get("options", []) if o["name"] == name), None)


def price_input(size: dict) -> PriceIn | None:
    price = size.get("price")
    if not price:
        return None
    amount = price["product"]
    basic = price.get("basic", 0)
    return PriceIn(currency="RUB", amount=amount, compare_at_amount=basic if basic > amount else None)


async def ensure(session, model, field: str, value: str, **defaults):  # type: ignore[no-untyped-def]
    obj = await session.scalar(select(model).where(getattr(model, field) == value))
    if obj is None:
        obj = model(**{field: value, **defaults})
        session.add(obj)
        await session.flush()
    return obj


async def import_rows(data_dir: Path, *, apply: bool, hide_demo: bool) -> dict:
    snapshot, rows = read_rows(data_dir)
    report = {"sourceCards": len(rows), "created": 0, "skipped": 0, "photos": 0, "demoHidden": 0, "applied": apply}
    async with get_sessionmaker()() as session:
        existing = set((await session.scalars(select(Product.sku))).all())
        pending = [r for r in rows if f"WB-{r[0]['id']}" not in existing]
        report["skipped"] = len(rows) - len(pending)
        if not apply:
            report["wouldCreate"] = len(pending)
            return report
        recommended = await session.scalar(select(Collection).where(Collection.slug == "recommended"))
        category_images = set()
        for source, card, photos in pending:
            article = source["id"]
            category_slug, category_name, type_code, type_name = SUBJECTS[source["subjectId"]]
            category = await ensure(session, Category, "slug", category_slug, name=category_name)
            await ensure(session, ProductType, "code", type_code, name=type_name)
            raw_material = option(card, "Материал верха")
            material_code = None
            if raw_material:
                material_code = "wb-" + slugify(raw_material, 36)
                await ensure(session, Material, "code", material_code, name=raw_material[:60])
            source_color = source["colors"][0]
            rgb = source_color["id"]
            color_code = f"wb-{rgb:06x}-{slugify(source_color['name'], 25)}"[:40]
            color = await ensure(
                session,
                Color,
                "code",
                color_code,
                name=source_color["name"][:60],
                hex=f"#{rgb:06X}",
                sku_code=f"{rgb:06X}",
            )
            variants = []
            size_ids = set()
            for index, size in enumerate(source["sizes"]):
                code = size["origName"] or size["name"]
                if not code or code in size_ids:
                    continue
                size_ids.add(code)
                await ensure(session, Size, "code", code, label=code, sort_order=index, group="top")
                price = price_input(size)
                variants.append(
                    VariantIn(
                        color_code=color.code,
                        size_code=code,
                        sku=f"WB-{article}-{size['optionId']}",
                        prices=[price] if price else [],
                        initial_stock=0,
                    )
                )
            # Size charts are specific to the card, never borrowed from the demo catalogue.
            table = card.get("sizes_table") or {}
            guide = None
            if table.get("details_props") and table.get("values"):
                guide = SizeGuide(
                    name=f"Wildberries {article}",
                    columns={"ru": ["Размер", *table["details_props"]]},
                    rows=[{"sizeCode": s["tech_size"], "values": s["details"]} for s in table["values"]],
                )
                session.add(guide)
                await session.flush()
            prices = [p for size in source["sizes"] if (p := price_input(size))]
            lowest = min(prices, key=lambda p: p.amount)
            attrs = {
                "wildberries": {
                    "article": article,
                    "url": f"https://www.wildberries.ru/catalog/{article}/detail.aspx",
                    "capturedAt": snapshot["capturedAt"],
                    "vendorCode": card.get("vendor_code"),
                    "rating": source.get("rating"),
                    "feedbacks": source.get("feedbacks"),
                    "marketplaceQuantity": source.get("totalQuantity"),
                    "priceRUB": lowest.amount,
                    "priceKind": "product_without_wallet",
                    "localStockImported": False,
                },
                "wbOptions": {o["name"]: o["value"] for o in card.get("options", [])},
            }
            product = await admin_service.create_product(
                session,
                ProductCreate(
                    name=card["imt_name"],
                    sku=f"WB-{article}",
                    slug=f"{slugify(card['imt_name'], 140)}-{article}",
                    category_id=category.id,
                    product_type_code=type_code,
                    material_code=material_code,
                    description=card.get("description", ""),
                    composition=option(card, "Состав"),
                    care=option(card, "Уход за вещами"),
                    fit=option(card, "Покрой"),
                    country_of_origin=option(card, "Страна производства"),
                    size_guide_id=guide.id if guide else None,
                    prices=[lowest],
                    variants=variants,
                    attributes=attrs,
                    tone="#F3F2EF",
                    is_new=True,
                    popularity=min(source.get("feedbacks", 0), 1_000_000),
                    is_featured=source.get("feedbacks", 0) >= 1000,
                    collection_ids=[recommended.id] if recommended and source.get("feedbacks", 0) >= 1000 else [],
                ),
                ACTOR,
            )
            for index, photo in enumerate(photos):
                media = await store_image(
                    session,
                    photo.read_bytes(),
                    "image/webp",
                    filename=photo.name,
                    alt=product.name,
                    folder="wildberries",
                )
                await admin_service.attach_image(
                    session, product, media.id, alt=product.name, color_code=color.code, is_primary=index == 0
                )
                report["photos"] += 1
                if index == 0 and category.id not in category_images:
                    if category.image is None or category.image.is_demo:
                        category.image_id = media.id
                    category_images.add(category.id)
            await admin_service.set_status(session, product, ProductStatus.published, ACTOR)
            report["created"] += 1
            if report["created"] % 20 == 0:
                print(f"Prepared {report['created']} products / {report['photos']} photos", flush=True)
        # Reversible hiding, only after every real product was validated and prepared.
        if hide_demo:
            demos = (
                (
                    await session.scalars(
                        select(Product).where(
                            Product.is_demo.is_(True),
                            Product.status == ProductStatus.published,
                        )
                    )
                )
                .unique()
                .all()
            )
            for product in demos:
                await admin_service.set_status(session, product, ProductStatus.hidden, ACTOR)
            report["demoHidden"] = len(demos)
        await session.commit()
    await dispose_engine()
    (data_dir / "import-report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=DATA)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--hide-demo", action="store_true")
    args = parser.parse_args()
    print(json.dumps(asyncio.run(import_rows(args.data_dir, apply=args.apply, hide_demo=args.hide_demo)), indent=2))


if __name__ == "__main__":
    main()
