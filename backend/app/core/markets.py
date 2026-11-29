"""Sales markets: country + currency + phone format + regions + checkout rules.

Mirrors ``frontend/src/config/markets.ts`` so that the backend re-validates exactly the same rules.
Prices are entered manually per currency — there is no currency conversion anywhere.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from app.core.config import get_settings

LOCALES = ("ru", "tk")


@dataclass(frozen=True)
class MarketConfig:
    code: str
    currency: str
    default_locale: str
    phone_country_code: str
    phone_national_digits: int
    phone_trunk_prefix: str | None
    regions: dict[str, dict[str, str]]
    email_required: bool
    postal_code_required: bool
    postal_code_pattern: str | None
    timezone: str

    def region_name(self, code: str, locale: str) -> str:
        names = self.regions.get(code)
        return (names.get(locale) or names.get("ru") or code) if names else code


MARKETS: dict[str, MarketConfig] = {
    "RU": MarketConfig(
        code="RU",
        currency="RUB",
        default_locale="ru",
        phone_country_code="7",
        phone_national_digits=10,
        phone_trunk_prefix="8",
        regions={
            "msk": {"ru": "Москва", "tk": "Moskwa"},
            "mo": {"ru": "Московская область", "tk": "Moskwa oblasty"},
            "spb": {"ru": "Санкт-Петербург", "tk": "Sankt-Peterburg"},
            "lo": {"ru": "Ленинградская область", "tk": "Leningrad oblasty"},
            "krd": {"ru": "Краснодарский край", "tk": "Krasnodar ülkesi"},
            "svr": {"ru": "Свердловская область", "tk": "Swerdlowsk oblasty"},
            "tat": {"ru": "Республика Татарстан", "tk": "Tatarystan Respublikasy"},
            "nsk": {"ru": "Новосибирская область", "tk": "Nowosibirsk oblasty"},
            "other": {"ru": "Другой регион", "tk": "Başga sebit"},
        },
        # Email is needed for the electronic receipt under 54-ФЗ (requires accountant confirmation).
        email_required=True,
        postal_code_required=True,
        postal_code_pattern=r"^\d{6}$",
        timezone="Europe/Moscow",
    ),
    "TM": MarketConfig(
        code="TM",
        currency="TMT",
        default_locale="ru",
        phone_country_code="993",
        phone_national_digits=8,
        phone_trunk_prefix=None,
        regions={
            "ag": {"ru": "Ашхабад", "tk": "Aşgabat"},
            "ah": {"ru": "Ахалский велаят", "tk": "Ahal welaýaty"},
            "bn": {"ru": "Балканский велаят", "tk": "Balkan welaýaty"},
            "dz": {"ru": "Дашогузский велаят", "tk": "Daşoguz welaýaty"},
            "lb": {"ru": "Лебапский велаят", "tk": "Lebap welaýaty"},
            "mr": {"ru": "Марыйский велаят", "tk": "Mary welaýaty"},
        },
        email_required=False,
        postal_code_required=False,
        postal_code_pattern=r"^\d{6}$",
        timezone="Asia/Ashgabat",
    ),
}

CURRENCIES = {m.currency for m in MARKETS.values()}


def enabled_markets() -> list[MarketConfig]:
    return [MARKETS[code] for code in get_settings().enabled_markets if code in MARKETS]


def get_market(code: str | None) -> MarketConfig:
    settings = get_settings()
    code = (code or settings.default_market).upper()
    if code not in MARKETS or code not in settings.enabled_markets:
        code = settings.default_market
    return MARKETS[code]


def normalize_phone(raw: str, market: MarketConfig) -> str | None:
    """Phone → E.164 (+79991234567) or None. Same algorithm as the frontend."""
    digits = re.sub(r"\D", "", raw or "")
    cc, n, trunk = market.phone_country_code, market.phone_national_digits, market.phone_trunk_prefix
    if trunk and len(digits) == n + len(trunk) and digits.startswith(trunk):
        digits = cc + digits[len(trunk) :]
    if len(digits) == n:
        digits = cc + digits
    if len(digits) != len(cc) + n or not digits.startswith(cc):
        return None
    return f"+{digits}"


def normalize_any_phone(raw: str) -> str | None:
    for market in MARKETS.values():
        phone = normalize_phone(raw, market)
        if phone:
            return phone
    return None
