"""Mirror a verified public WB size/warehouse stock snapshot into the store.

Explicit opt-in: dry run by default, --apply writes inventory movements and audit.
The same snapshot is applied once per product, so reruns do not replenish sales.
"""

from __future__ import annotations

import argparse
import asyncio
import json
from datetime import datetime
from pathlib import Path

from sqlalchemy import select

from app.db.session import dispose_engine, get_sessionmaker
from app.modules.admin.audit import record
from app.modules.catalog.models import Product
from app.modules.inventory import service
from app.modules.inventory.models import Inventory, MovementReason
from scripts.import_wildberries import ACTOR, DATA


def read_stock(path: Path) -> tuple[dict, dict[str, dict[str, int]]]:
    snapshot = json.loads(path.read_text(encoding="utf-8"))
    if snapshot.get("brandId") != 312246020:
        raise ValueError("Expected SKOS brand 312246020")
    captured = datetime.fromisoformat(snapshot["capturedAt"].replace("Z", "+00:00"))
    if captured.tzinfo is None:
        raise ValueError("Stock timestamp requires timezone")
    products = {}
    for product in snapshot["products"]:
        article = product["id"]
        if type(article) is not int or article <= 0 or product.get("brandId") != 312246020:
            raise ValueError("Invalid stock article/brand")
        sku = f"WB-{article}"
        if sku in products:
            raise ValueError(f"Duplicate stock article: {sku}")
        variants = {}
        for size in product["sizes"]:
            option = size["optionId"]
            if type(option) is not int or option <= 0:
                raise ValueError(f"Invalid option: {sku}")
            variant_sku = f"{sku}-{option}"
            if variant_sku in variants:
                raise ValueError(f"Duplicate option: {variant_sku}")
            warehouses = {}
            for stock in size["stocks"]:
                warehouse, quantity = stock["warehouse"], stock["quantity"]
                if type(quantity) is not int or quantity < 0 or quantity > 100_000:
                    raise ValueError(f"Invalid stock quantity: {variant_sku}")
                if type(warehouse) is not int or warehouse <= 0 or warehouse in warehouses:
                    raise ValueError(f"Invalid/duplicate warehouse: {variant_sku}")
                warehouses[warehouse] = quantity
            variants[variant_sku] = sum(warehouses.values())
        products[sku] = variants
    if not products:
        raise ValueError("Empty stock snapshot")
    return snapshot, products


async def sync_stock(path: Path, *, apply: bool) -> dict:
    snapshot, rows = read_stock(path)
    report = {
        "sourceCards": len(rows),
        "products": 0,
        "variants": 0,
        "quantity": 0,
        "changed": 0,
        "skippedProducts": 0,
        "applied": apply,
        "capturedAt": snapshot["capturedAt"],
    }
    async with get_sessionmaker()() as session:
        products = (
            (
                await session.scalars(
                    select(Product).where(Product.sku.in_(rows)).order_by(Product.sku).with_for_update(of=Product)
                )
            )
            .unique()
            .all()
        )
        if {p.sku for p in products} != set(rows):
            raise ValueError("Import all snapshot products before syncing stock")
        warehouse = await service.default_warehouse(session)
        for product in products:
            expected = rows[product.sku]
            local = {v.sku: v for v in product.variants}
            if set(local) - set(expected):
                raise ValueError(f"Snapshot is missing imported variants: {product.sku}")
            # WB detail also returns retired options absent from the original catalogue.
            # They may be ignored only when their quantity is zero.
            if any(qty for sku, qty in expected.items() if sku not in local):
                raise ValueError(f"Import new available sizes before syncing: {product.sku}")
            attrs = dict(product.attributes or {})
            wb = dict(attrs.get("wildberries") or {})
            if wb.get("stockCapturedAt") == snapshot["capturedAt"]:
                report["skippedProducts"] += 1
                continue
            if wb.get("stockCapturedAt") and datetime.fromisoformat(
                wb["stockCapturedAt"].replace("Z", "+00:00")
            ) > datetime.fromisoformat(snapshot["capturedAt"].replace("Z", "+00:00")):
                raise ValueError("Cannot apply an older stock snapshot")
            report["products"] += 1
            for sku, variant in sorted(local.items()):
                quantity = expected[sku]
                inv = await session.scalar(
                    select(Inventory)
                    .where(Inventory.variant_id == variant.id, Inventory.warehouse_id == warehouse.id)
                    .with_for_update()
                )
                if inv is not None and quantity < inv.reserved:
                    raise ValueError(f"WB stock is below existing reservations: {sku}")
                report["variants"] += 1
                report["quantity"] += quantity
                if quantity != (inv.on_hand if inv else 0):
                    report["changed"] += 1
                    if apply:
                        await service.adjust(
                            session,
                            variant_id=variant.id,
                            warehouse_id=warehouse.id,
                            set_on_hand=quantity,
                            reason=MovementReason.import_,
                            comment=f"Wildberries stock snapshot {snapshot['capturedAt']}; {sku}",
                            actor_user_id=None,
                        )
            if apply:
                wb.update(
                    stockCapturedAt=snapshot["capturedAt"], stockSource=snapshot["source"], localStockImported=True
                )
                product.attributes = {**attrs, "wildberries": wb}
                await record(
                    session,
                    ACTOR,
                    "inventory.import_wildberries",
                    entity_type="product",
                    entity_id=product.id,
                    changes={
                        "capturedAt": snapshot["capturedAt"],
                        "warehouseId": warehouse.id,
                        "quantities": {s: expected[s] for s in local},
                    },
                )
        if apply:
            await session.commit()
    await dispose_engine()
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--snapshot", type=Path, default=DATA / "stock.json")
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    report = asyncio.run(sync_stock(args.snapshot, apply=args.apply))
    print(json.dumps(report, indent=2))
    if args.apply:
        args.snapshot.with_name("stock-report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
