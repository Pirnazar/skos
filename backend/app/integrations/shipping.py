"""Shipping provider interface.

Implemented: ``manual`` (store-defined tariffs, tracking numbers entered by staff) and ``pickup``
(store pickup points from method settings).
Not connected: CDEK, Russian Post, Boxberry — they need a contract, API credentials and verification in the
provider sandbox. Until then their methods are reported as unavailable; no undocumented APIs are called and
no prices are invented.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Protocol

from app.core.errors import IntegrationNotConfigured


@dataclass
class Destination:
    country: str
    region: str
    city: str = ""
    postal_code: str = ""


@dataclass
class ShippingQuote:
    amount: int | None  # None = calculated by the store after the order
    is_final: bool
    eta_text: str | None = None


@dataclass
class PickupPoint:
    id: str
    name: str
    address: str
    city: str = ""
    hours: str | None = None


@dataclass
class TrackingEvent:
    status: str
    description: str
    occurred_at: datetime
    location: str | None = None
    raw: dict = field(default_factory=dict)


class ShippingProvider(Protocol):
    code: str
    status: str  # ready | not_connected

    def is_configured(self) -> bool: ...

    def quote(self, method, destination: Destination, goods_amount: int) -> ShippingQuote: ...  # type: ignore[no-untyped-def]

    def pickup_points(self, method, city: str | None) -> list[PickupPoint]: ...  # type: ignore[no-untyped-def]

    async def create_shipment(self, order, shipment) -> dict: ...  # type: ignore[no-untyped-def]

    async def track(self, shipment) -> list[TrackingEvent]: ...  # type: ignore[no-untyped-def]


class ManualProvider:
    """Explicit tariffs configured by the store (price per method, optional per-region price, free threshold)."""

    code = "manual"
    status = "ready"

    def is_configured(self) -> bool:
        return True

    def quote(self, method, destination: Destination, goods_amount: int) -> ShippingQuote:  # type: ignore[no-untyped-def]
        price = (method.region_prices or {}).get(destination.region, method.price_amount)
        if price is None:
            return ShippingQuote(None, False, method.eta_text)
        if method.free_from_amount is not None and goods_amount >= method.free_from_amount:
            price = 0
        return ShippingQuote(int(price), True, method.eta_text)

    def pickup_points(self, method, city: str | None) -> list[PickupPoint]:  # type: ignore[no-untyped-def]
        points = (method.settings or {}).get("pickupPoints", [])
        return [
            PickupPoint(
                id=str(p["id"]),
                name=p.get("name", ""),
                address=p.get("address", ""),
                city=p.get("city", ""),
                hours=p.get("hours"),
            )
            for p in points
            if not city or p.get("city", "").lower() == city.lower()
        ]

    async def create_shipment(self, order, shipment) -> dict:  # type: ignore[no-untyped-def]
        # Manual delivery: the tracking number (if any) is entered by staff through the admin API.
        return {"mode": "manual"}

    async def track(self, shipment) -> list[TrackingEvent]:  # type: ignore[no-untyped-def]
        return []


class PickupProvider(ManualProvider):
    code = "pickup"


class NotConnectedProvider:
    status = "not_connected"

    def __init__(self, code: str, title: str) -> None:
        self.code = code
        self.title = title

    def is_configured(self) -> bool:
        return False

    def _fail(self) -> IntegrationNotConfigured:
        return IntegrationNotConfigured(
            f"Интеграция «{self.title}» не подключена: требуются договор, ключи API и проверка в тестовой среде",
            code="shipping_provider_not_connected",
        )

    def quote(self, method, destination: Destination, goods_amount: int) -> ShippingQuote:  # type: ignore[no-untyped-def]
        raise self._fail()

    def pickup_points(self, method, city: str | None) -> list[PickupPoint]:  # type: ignore[no-untyped-def]
        raise self._fail()

    async def create_shipment(self, order, shipment) -> dict:  # type: ignore[no-untyped-def]
        raise self._fail()

    async def track(self, shipment) -> list[TrackingEvent]:  # type: ignore[no-untyped-def]
        raise self._fail()


PROVIDERS: dict[str, ShippingProvider] = {
    "manual": ManualProvider(),
    "pickup": PickupProvider(),
    "cdek": NotConnectedProvider("cdek", "СДЭК"),
    "russian_post": NotConnectedProvider("russian_post", "Почта России"),
    "boxberry": NotConnectedProvider("boxberry", "Boxberry"),
}


def get_shipping_provider(code: str) -> ShippingProvider:
    return PROVIDERS.get(code) or NotConnectedProvider(code, code)
