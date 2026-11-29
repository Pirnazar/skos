"""Download public product details and photos for a saved WB brand listing.

The listing is captured from the public brand page (no authentication is saved).
CDN routes come from Wildberries' public ImgServer routing table.
"""

from __future__ import annotations

import argparse
import asyncio
import json
from pathlib import Path

import httpx

DATA = Path(__file__).resolve().parents[1] / "data" / "wildberries"


def cdn_base(article: int, routes: list[dict]) -> str:
    volume = article // 100_000
    shard = next(r["shard"] for r in routes if r["min"] <= volume <= r["max"])
    return f"https://basket-{shard}.wbcontent.net/vol{volume}/part{article // 1000}/{article}"


async def fetch(data_dir: Path, photos: int) -> dict:
    snapshot = json.loads((data_dir / "catalog.json").read_text(encoding="utf-8"))
    routes = json.loads((data_dir / "cdn-routes.json").read_text(encoding="utf-8"))
    (data_dir / "cards").mkdir(exist_ok=True)
    (data_dir / "photos").mkdir(exist_ok=True)
    semaphore = asyncio.Semaphore(6)
    report = {"downloaded": 0, "photos": 0, "errors": []}
    async with httpx.AsyncClient(timeout=25, follow_redirects=False) as client:

        async def download(product: dict) -> None:
            article = product["id"]
            async with semaphore:
                try:
                    base = cdn_base(article, routes)
                    target = data_dir / "cards" / f"{article}.json"
                    if not target.exists():
                        response = await client.get(f"{base}/info/ru/card.json")
                        response.raise_for_status()
                        card = response.json()
                        if card.get("nm_id") != article or card.get("selling", {}).get("brand_name") != "SKOS":
                            raise ValueError(f"Unexpected article or brand: {article}")
                        target.write_text(json.dumps(card, ensure_ascii=False, indent=2), encoding="utf-8")
                    card = json.loads(target.read_text(encoding="utf-8"))
                    for number in range(1, min(photos, card.get("media", {}).get("photo_count", 0)) + 1):
                        photo = data_dir / "photos" / f"{article}-{number}.webp"
                        if not photo.exists():
                            response = await client.get(f"{base}/images/big/{number}.webp")
                            response.raise_for_status()
                            photo.write_bytes(response.content)
                        report["photos"] += 1
                    report["downloaded"] += 1
                    if report["downloaded"] % 20 == 0:
                        print(f"Downloaded {report['downloaded']} cards / {report['photos']} photos", flush=True)
                except (httpx.HTTPError, ValueError, StopIteration) as exc:
                    report["errors"].append({"article": article, "error": str(exc)})
                    print(f"Failed {article}: {exc}", flush=True)

        await asyncio.gather(*(download(p) for p in snapshot["products"]))
    (data_dir / "fetch-report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=DATA)
    parser.add_argument("--photos", type=int, default=3)
    args = parser.parse_args()
    if not 1 <= args.photos <= 30:
        parser.error("--photos must be between 1 and 30")
    print(json.dumps(asyncio.run(fetch(args.data_dir, args.photos)), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
