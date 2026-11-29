"""Localized field access. Primary language (ru) lives in columns, others in ``translations[locale][field]``."""

from __future__ import annotations

from typing import Any

PRIMARY_LOCALE = "ru"


def tr(obj: Any, field: str, locale: str) -> str:
    base = getattr(obj, field, None)
    if locale != PRIMARY_LOCALE:
        translations = getattr(obj, "translations", None) or {}
        value = (translations.get(locale) or {}).get(field)
        if value:
            return value
    return base or ""


def tr_dict(data: dict, field: str, locale: str) -> Any:
    """Same as ``tr`` for JSON settings: {"slogan": "...", "translations": {"tk": {"slogan": "..."}}}."""
    if locale != PRIMARY_LOCALE:
        value = ((data.get("translations") or {}).get(locale) or {}).get(field)
        if value:
            return value
    return data.get(field)


LABELS: dict[str, dict[str, str]] = {
    "sku": {"ru": "Артикул", "tk": "Artikul"},
    "category": {"ru": "Категория", "tk": "Kategoriýa"},
    "type": {"ru": "Тип", "tk": "Görnüşi"},
    "material": {"ru": "Материал", "tk": "Material"},
    "fit": {"ru": "Посадка", "tk": "Biçüw"},
    "country": {"ru": "Страна производства", "tk": "Öndürilen ýurdy"},
    "country_unknown": {"ru": "Уточняется", "tk": "Anyklanýar"},
    "one_size": {"ru": "Единый", "tk": "Ýeke ölçeg"},
    "demo_photo": {"ru": "демо-фото", "tk": "demo surat"},
}


def label(key: str, locale: str) -> str:
    entry = LABELS.get(key, {})
    return entry.get(locale) or entry.get(PRIMARY_LOCALE) or key
