"""Demo data for local development: `python -m scripts.seed_demo` (idempotent; --force re-checks pieces).

Everything created here is explicitly DEMO: products are flagged ``is_demo``, SKUs start with ``DEMO-``,
images are generated placeholders labelled "DEMO", legal documents are unapproved drafts, demo orders have
``is_demo=true``. None of it is a real SKOS product, price or rule.
Catalog mirrors the frontend mock (frontend/src/infrastructure/mock/data/products.ts) + 4 extra models.
"""

from __future__ import annotations

import asyncio
import io
import random
import secrets
from datetime import UTC, datetime, timedelta

from PIL import Image, ImageDraw, ImageFont
from sqlalchemy import select

from app.core.config import get_settings
from app.core.context import StoreContext
from app.core.markets import MARKETS
from app.core.security import hash_password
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
from app.modules.checkout import service as checkout
from app.modules.checkout.schemas import AddressIn, CheckoutDraft, ConsentsIn, ContactIn
from app.modules.compliance.models import LegalDocument
from app.modules.content.models import Banner, ContentPage, FaqItem, HomeBlock, StoreSetting
from app.modules.media.service import store_image
from app.modules.orders import service as orders
from app.modules.orders.models import ActorType, OrderStatus
from app.modules.payments.models import PaymentMethod
from app.modules.promotions.models import Promotion
from app.modules.shipping.models import ShippingMethod
from app.modules.users.models import CustomerProfile, User

SEED = Actor(user_id=None, email="seed@demo")
DEMO_NOTE = "(демо)"

COLORS = {
    "ecru": ("#EDE6D6", "Экрю", "Krem", "ECR"),
    "sand": ("#C9B99E", "Песочный", "Çäge reňki", "SND"),
    "green": ("#24392F", "Тёмно-зелёный", "Goýy ýaşyl", "GRN"),
    "graphite": ("#3A3D3A", "Графит", "Grafit", "GRF"),
    "white": ("#FFFFFF", "Белый", "Ak", "WHT"),
    "brown": ("#6B4E3A", "Коричневый", "Goňur", "BRN"),
    "grey": ("#A7A9A4", "Серый меланж", "Çal melanž", "GRY"),
    "black": ("#1D1F1E", "Чёрный", "Gara", "BLK"),
    "olive": ("#6B6E52", "Оливковый", "Zeýtun reňki", "OLV"),
    "navy": ("#232B3B", "Тёмно-синий", "Goýy gök", "NVY"),
    "sky": ("#B9CCE0", "Голубой", "Açyk gök", "SKY"),
    "indigo": ("#3B5578", "Индиго", "Indigo", "IND"),
}
SIZE_GROUPS = {
    "top": ["S", "M", "L", "XL", "XXL"],
    "suit": ["46", "48", "50", "52", "54"],
    "jeans": ["30", "31", "32", "33", "34", "36"],
    "belt": ["90", "95", "100", "105"],
    "one": ["one"],
}
CATEGORIES = [
    ("suits", "Костюмы и пиджаки", "Kostýumlar we pijaklar", "#D3D5D0"),
    ("shirts", "Рубашки", "Köýnekler", "#DFE2DA"),
    ("polo", "Поло и футболки", "Polo we futbolkalar", "#E6E0D3"),
    ("trousers", "Брюки и джинсы", "Balaklar we jinsler", "#DDD5C5"),
    ("knitwear", "Трикотаж", "Trikotaž", "#D9DDD6"),
    ("outerwear", "Верхняя одежда", "Daşky eşikler", "#DCD3C6"),
    ("accessories", "Аксессуары", "Aksessuarlar", "#DED6CB"),
]
TYPES = {
    "polo": ("Поло", "Polo"),
    "tee": ("Футболка", "Futbolka"),
    "shirt": ("Рубашка", "Köýnek"),
    "trousers": ("Брюки", "Balak"),
    "jeans": ("Джинсы", "Jins"),
    "blazer": ("Пиджак", "Pijak"),
    "suit": ("Костюм", "Kostýum"),
    "jumper": ("Джемпер", "Jemper"),
    "cardigan": ("Кардиган", "Kardigan"),
    "jacket": ("Куртка", "Kurtka"),
    "belt": ("Ремень", "Guşak"),
    "scarf": ("Шарф", "Şarf"),
    "coat": ("Пальто", "Palto"),
}
MATERIALS = {
    "cotton": ("Хлопок", "Pagta"),
    "linen": ("Лён", "Zygyr"),
    "wool": ("Шерсть", "Ýüň"),
    "viscose": ("Вискоза", "Wiskoza"),
    "leather": ("Кожа", "Deri"),
    "synthetic": ("Синтетика", "Sintetika"),
}
SIZE_GUIDES = {
    "top": (
        ["Размер", "Обхват груди", "Обхват талии", "Длина рукава", "Рост"],
        {
            "S": ["96", "82", "62", "170–176"],
            "M": ["100", "86", "63", "176–182"],
            "L": ["104", "90", "64", "176–182"],
            "XL": ["108", "94", "65", "182–188"],
            "XXL": ["112", "98", "66", "182–188"],
        },
    ),
    "suit": (
        ["Размер", "Обхват груди", "Обхват талии", "Длина рукава", "Рост"],
        {
            "46": ["92", "80", "62", "170–176"],
            "48": ["96", "84", "63", "176–182"],
            "50": ["100", "88", "64", "176–182"],
            "52": ["104", "92", "65", "182–188"],
            "54": ["108", "96", "65", "182–188"],
        },
    ),
    "jeans": (
        ["Размер (W)", "Обхват талии", "Обхват бёдер"],
        {
            "30": ["76", "94"],
            "31": ["79", "96"],
            "32": ["81", "99"],
            "33": ["84", "101"],
            "34": ["86", "104"],
            "36": ["91", "109"],
        },
    ),
}

# (slug, category, type, material, name_ru, name_tk, RUB, TMT, compare_rub, compare_tmt, is_new, popularity,
#  recommended, size_group, stock {color: {size: qty}}, tone)
PRODUCTS = [
    (
        "polo-iz-trikotazhnogo-khlopka",
        "polo",
        "polo",
        "cotton",
        "Поло из трикотажного хлопка",
        "Trikotaž pagta polo",
        4990,
        350,
        None,
        None,
        True,
        160,
        True,
        "top",
        {
            "ecru": {"S": 4, "M": 6, "L": 3, "XL": 2, "XXL": 0},
            "sand": {"S": 2, "M": 3, "L": 1, "XL": 0, "XXL": 1},
            "white": {"M": 5, "L": 4, "XL": 2},
        },
        "#E6E0D3",
    ),
    (
        "polo-iz-khlopkovogo-pike",
        "polo",
        "polo",
        "cotton",
        "Поло из хлопкового пике",
        "Pagta pike polo",
        3990,
        280,
        None,
        None,
        True,
        120,
        False,
        "top",
        {
            "navy": {"S": 0, "M": 5, "L": 5, "XL": 3, "XXL": 1},
            "white": {"S": 2, "M": 3, "L": 0, "XL": 2, "XXL": 0},
            "green": {"M": 2, "L": 3, "XL": 1},
        },
        "#E3E3DE",
    ),
    (
        "rubashka-iz-lna",
        "shirts",
        "shirt",
        "linen",
        "Рубашка из льна",
        "Zygyr köýnek",
        5490,
        390,
        None,
        None,
        True,
        150,
        True,
        "top",
        {
            "green": {"S": 2, "M": 4, "L": 4, "XL": 2, "XXL": 1},
            "white": {"S": 1, "M": 3, "L": 2, "XL": 1, "XXL": 0},
            "sand": {"S": 0, "M": 2, "L": 2, "XL": 1},
        },
        "#DFE2DA",
    ),
    (
        "rubashka-oksford",
        "shirts",
        "shirt",
        "cotton",
        "Рубашка оксфорд",
        "Oksford köýnek",
        5990,
        420,
        None,
        None,
        False,
        140,
        True,
        "top",
        {"sky": {"S": 2, "M": 4, "L": 4, "XL": 1, "XXL": 0}, "white": {"S": 3, "M": 5, "L": 3, "XL": 2, "XXL": 1}},
        "#E3E6EA",
    ),
    (
        "bryuki-chinos-pryamogo-kroya",
        "trousers",
        "trousers",
        "cotton",
        "Брюки-чинос прямого кроя",
        "Göni biçüwli çinos balak",
        6490,
        480,
        None,
        None,
        False,
        130,
        True,
        "suit",
        {
            "sand": {"46": 3, "48": 5, "50": 4, "52": 2, "54": 0},
            "graphite": {"46": 1, "48": 2, "50": 3, "52": 1, "54": 1},
            "olive": {"48": 2, "50": 1, "52": 0},
        },
        "#DDD5C5",
    ),
    (
        "dzhinsy-pryamogo-kroya",
        "trousers",
        "jeans",
        "cotton",
        "Джинсы прямого кроя",
        "Göni biçüwli jins",
        5990,
        450,
        None,
        None,
        False,
        110,
        False,
        "jeans",
        {
            "indigo": {"30": 2, "31": 3, "32": 5, "33": 3, "34": 2, "36": 1},
            "graphite": {"30": 0, "31": 1, "32": 2, "33": 1, "34": 0},
        },
        "#D8D9D6",
    ),
    (
        "pidzhak-odnobortnyi",
        "suits",
        "blazer",
        "wool",
        "Пиджак однобортный",
        "Bir hatar düwmeli pijak",
        12990,
        950,
        None,
        None,
        True,
        90,
        True,
        "suit",
        {"black": {"46": 0, "48": 2, "50": 1, "52": 0}, "sand": {"46": 1, "48": 1, "50": 2}},
        "#D6D7D1",
    ),
    (
        "kostyum-iz-shersti",
        "suits",
        "suit",
        "wool",
        "Костюм из шерсти",
        "Ýüň kostýum",
        None,
        2490,
        None,
        None,
        False,
        70,
        False,
        "suit",
        {"navy": {"46": 1, "48": 3, "50": 3, "52": 2, "54": 1}, "graphite": {"48": 1, "50": 2, "52": 1}},
        "#D3D5D0",
    ),
    (
        "dzhemper-iz-khlopka",
        "knitwear",
        "jumper",
        "cotton",
        "Джемпер из хлопка",
        "Pagta jemper",
        6290,
        460,
        None,
        None,
        True,
        100,
        False,
        "top",
        {
            "green": {"S": 3, "M": 4, "L": 4, "XL": 2},
            "sand": {"S": 1, "M": 2, "L": 3, "XL": 0},
            "grey": {"M": 2, "L": 2, "XL": 1},
        },
        "#D9DDD6",
    ),
    (
        "kurtka-rubashka-iz-tvila",
        "outerwear",
        "jacket",
        "cotton",
        "Куртка-рубашка из твила",
        "Twil köýnek-kurtka",
        8990,
        680,
        None,
        None,
        True,
        80,
        True,
        "top",
        {"olive": {"S": 2, "M": 3, "L": 2, "XL": 0}, "navy": {"S": 1, "M": 1, "L": 2, "XL": 1}},
        "#DCD3C6",
    ),
    (
        "kardigan-na-pugovitsakh",
        "knitwear",
        "cardigan",
        "wool",
        "Кардиган на пуговицах",
        "Düwmeli kardigan",
        8490,
        620,
        9990,
        720,
        False,
        50,
        False,
        "top",
        {"sand": {"S": 1, "M": 2, "L": 2, "XL": 1}, "ecru": {"S": 0, "M": 1, "L": 1, "XL": 0}},
        "#E4DDD0",
    ),
    (
        "rubashka-iz-viskozy",
        "shirts",
        "shirt",
        "viscose",
        "Рубашка из вискозы",
        "Wiskoza köýnek",
        5790,
        410,
        None,
        None,
        False,
        60,
        False,
        "top",
        {"navy": {"S": 2, "M": 3, "L": 3, "XL": 2, "XXL": 1}},
        "#D7D8DA",
    ),
    (
        "futbolka-iz-plotnogo-khlopka",
        "polo",
        "tee",
        "cotton",
        "Футболка из плотного хлопка",
        "Galyň pagta futbolka",
        2490,
        190,
        None,
        240,
        False,
        40,
        False,
        "top",
        {
            "white": {"S": 6, "M": 8, "L": 8, "XL": 4, "XXL": 2},
            "graphite": {"S": 3, "M": 5, "L": 5, "XL": 2, "XXL": 1},
            "sand": {"S": 2, "M": 3, "L": 3, "XL": 1},
        },
        "#E8E5DE",
    ),
    (
        "kurtka-bomber",
        "outerwear",
        "jacket",
        "synthetic",
        "Куртка-бомбер",
        "Bomber kurtka",
        None,
        990,
        None,
        None,
        False,
        20,
        False,
        "top",
        {"olive": {"S": 0, "M": 0, "L": 0, "XL": 0}, "black": {"S": 0, "M": 0, "L": 0, "XL": 0}},
        "#D7D8CF",
    ),
    (
        "kozhanyi-remen",
        "accessories",
        "belt",
        "leather",
        "Кожаный ремень",
        "Deri guşak",
        None,
        180,
        None,
        None,
        False,
        30,
        False,
        "belt",
        {"brown": {"90": 5, "95": 5, "100": 4, "105": 2}, "black": {"90": 2, "95": 3, "100": 3, "105": 1}},
        "#DED6CB",
    ),
    (
        "sharf-iz-shersti",
        "accessories",
        "scarf",
        "wool",
        "Шарф из шерсти",
        "Ýüň şarf",
        None,
        240,
        None,
        None,
        False,
        10,
        False,
        "one",
        {"sand": {"one": 6}, "grey": {"one": 2}, "green": {"one": 0}},
        "#E2DCCF",
    ),
    # +4 demo models (backend-only) to reach 20
    (
        "futbolka-s-dlinnym-rukavom",
        "polo",
        "tee",
        "cotton",
        "Футболка с длинным рукавом",
        "Uzyn ýeňli futbolka",
        2990,
        220,
        None,
        None,
        True,
        115,
        False,
        "top",
        {"black": {"S": 4, "M": 6, "L": 5, "XL": 3, "XXL": 1}, "ecru": {"S": 2, "M": 4, "L": 4, "XL": 2}},
        "#E7E3DA",
    ),
    (
        "bryuki-iz-lna",
        "trousers",
        "trousers",
        "linen",
        "Брюки из льна",
        "Zygyr balak",
        5990,
        440,
        6990,
        None,
        True,
        95,
        True,
        "suit",
        {"sand": {"46": 2, "48": 3, "50": 3, "52": 2}, "ecru": {"48": 2, "50": 2, "52": 1}},
        "#E2DCCD",
    ),
    (
        "palto-iz-shersti",
        "outerwear",
        "coat",
        "wool",
        "Пальто из шерсти",
        "Ýüň palto",
        19990,
        1490,
        None,
        None,
        False,
        65,
        False,
        "top",
        {"graphite": {"M": 2, "L": 2, "XL": 1}, "sand": {"M": 1, "L": 1}},
        "#D5D3CC",
    ),
    (
        "rubashka-v-kletku",
        "shirts",
        "shirt",
        "cotton",
        "Рубашка в клетку",
        "Gözenekli köýnek",
        4790,
        340,
        None,
        None,
        False,
        75,
        False,
        "top",
        {"navy": {"S": 2, "M": 3, "L": 3, "XL": 2}, "olive": {"M": 2, "L": 2, "XL": 1}},
        "#DADDD8",
    ),
]

ABOUT_SECTIONS = [
    {
        "paragraphs": [
            "SKOS — современная мужская одежда для работы, встреч, отдыха и каждого дня. "
            "Мы уверены: хороший стиль не должен быть привилегией.",
            "Поэтому мы соединяем актуальный дизайн, комфорт и практичность — "
            "и делаем это доступным для широкого круга покупателей.",
        ]
    },
    {
        "heading": "Актуальный дизайн",
        "paragraphs": ["Современные силуэты и спокойная палитра, которые легко сочетать."],
    },
    {"heading": "Комфорт", "paragraphs": ["Одежда, в которой удобно весь день — от встречи до вечера."]},
    {"heading": "Элегантность", "paragraphs": ["Сдержанность и аккуратная посадка вместо показной роскоши."]},
    {"heading": "Практичность", "paragraphs": ["Вещи, которые работают вместе и подходят для разных ситуаций."]},
]
PLACEHOLDER_PAGES = {
    "delivery": "Доставка",
    "payment": "Оплата",
    "returns": "Возврат и обмен",
    "contacts": "Контакты",
    "privacy": "Политика конфиденциальности",
    "terms": "Условия продажи",
    "personal-data-consent": "Согласие на обработку персональных данных",
}


def placeholder_png(label: str, tone: str, variant: int) -> bytes:
    rnd = random.Random(f"{label}-{variant}")
    base = tuple(int(tone[i : i + 2], 16) for i in (1, 3, 5))
    shade = tuple(max(0, min(255, c + rnd.randint(-18, 18) - variant * 10)) for c in base)
    image = Image.new("RGB", (900, 1200), shade)
    draw = ImageDraw.Draw(image)
    draw.rectangle([60, 60, 840, 1140], outline=(255, 255, 255), width=4)
    try:
        font = ImageFont.load_default(size=72)
        small = ImageFont.load_default(size=36)
    except TypeError:  # very old Pillow
        font = small = ImageFont.load_default()
    draw.text((450, 520), "SKOS", fill=(255, 255, 255), font=font, anchor="mm")
    draw.text((450, 620), "DEMO", fill=(255, 255, 255), font=small, anchor="mm")
    draw.text((450, 1080), label[:40], fill=(255, 255, 255), font=small, anchor="mm")
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


async def get_or_create(session, model, lookup: dict, **values):  # type: ignore[no-untyped-def]
    obj = await session.scalar(select(model).filter_by(**lookup))
    if obj is None:
        obj = model(**lookup, **values)
        session.add(obj)
        await session.flush()
    return obj


async def seed_dictionaries(session) -> dict:  # type: ignore[no-untyped-def]
    for order, (code, (hex_, ru, tk, sku)) in enumerate(COLORS.items()):
        await get_or_create(
            session,
            Color,
            {"code": code},
            name=ru,
            hex=hex_,
            sku_code=sku,
            translations={"tk": {"name": tk}},
            sort_order=order,
        )
    order = 0
    for group, codes in SIZE_GROUPS.items():
        for code in codes:
            label = "Единый" if code == "one" else code
            await get_or_create(
                session,
                Size,
                {"code": code},
                label=label,
                group=group,
                sort_order=order,
                translations={"tk": {"label": "Ýeke ölçeg"}} if code == "one" else {},
            )
            order += 1
    for code, (ru, tk) in MATERIALS.items():
        await get_or_create(session, Material, {"code": code}, name=ru, translations={"tk": {"name": tk}})
    for code, (ru, tk) in TYPES.items():
        await get_or_create(session, ProductType, {"code": code}, name=ru, translations={"tk": {"name": tk}})
    guides = {}
    for group, (columns, rows) in SIZE_GUIDES.items():
        guides[group] = await get_or_create(
            session,
            SizeGuide,
            {"name": f"Демо-сетка: {group}"},
            columns={"ru": columns, "tk": columns},
            rows=[{"sizeCode": k, "values": v} for k, v in rows.items()],
            note="Демонстрационные значения в сантиметрах (не утверждённая размерная сетка SKOS).",
            translations={"tk": {"note": "Görkeziş bahalary (tassyklanan ölçeg tory däl)."}},
        )
    return guides


async def seed_catalog(session, guides: dict) -> None:  # type: ignore[no-untyped-def]
    categories = {}
    for order, (slug, ru, tk, tone) in enumerate(CATEGORIES):
        categories[slug] = await get_or_create(
            session,
            Category,
            {"slug": slug},
            name=ru,
            tone=tone,
            sort_order=order,
            translations={"tk": {"name": tk}},
            is_published=True,
        )
    collections = {}
    for order, (slug, ru, tk, featured) in enumerate(
        [
            ("recommended", "Рекомендуем", "Maslahat berýäris", True),
            ("letnyaya-kollektsiya", "Летняя коллекция (демо)", "Tomusky kolleksiýa (demo)", True),
            ("bazovyi-garderob", "Базовый гардероб (демо)", "Esasy eşik toplumy (demo)", False),
        ]
    ):
        collections[slug] = await get_or_create(
            session,
            Collection,
            {"slug": slug},
            name=ru,
            sort_order=order,
            translations={"tk": {"name": tk}},
            is_featured=featured,
        )
    summer = {"rubashka-iz-lna", "bryuki-iz-lna", "polo-iz-trikotazhnogo-khlopka", "futbolka-iz-plotnogo-khlopka"}
    base = {
        "futbolka-iz-plotnogo-khlopka",
        "dzhinsy-pryamogo-kroya",
        "rubashka-oksford",
        "dzhemper-iz-khlopka",
        "futbolka-s-dlinnym-rukavom",
    }
    for index, (
        slug,
        cat,
        type_,
        material,
        ru,
        tk,
        rub,
        tmt,
        cmp_rub,
        cmp_tmt,
        is_new,
        popularity,
        recommended,
        group,
        stock,
        tone,
    ) in enumerate(PRODUCTS, start=1):
        if await session.scalar(select(Product.id).where(Product.slug == slug)):
            continue
        sku = f"DEMO-{index:03d}"
        prices = []
        if rub is not None:
            prices.append(
                PriceIn(currency="RUB", amount=rub * 100, compare_at_amount=cmp_rub * 100 if cmp_rub else None)
            )
        if tmt is not None:
            prices.append(
                PriceIn(currency="TMT", amount=tmt * 100, compare_at_amount=cmp_tmt * 100 if cmp_tmt else None)
            )
        variants = [
            VariantIn(color_code=color, size_code=size, initial_stock=qty)
            for color, sizes in stock.items()
            for size, qty in sizes.items()
        ]
        collection_ids = [
            collections[c].id
            for c, members in (("recommended", None), ("letnyaya-kollektsiya", summer), ("bazovyi-garderob", base))
            if (members is None and recommended) or (members is not None and slug in members)
        ]
        product = await admin_service.create_product(
            session,
            ProductCreate(
                name=ru,
                sku=sku,
                slug=slug,
                category_id=categories[cat].id,
                product_type_code=type_,
                material_code=material,
                size_guide_id=guides[group].id if group in guides else None,
                short_description=f"{ru} {DEMO_NOTE}",
                description=f"Демонстрационный товар. Описание, состав и цена не являются данными магазина SKOS. {ru}.",
                composition=f"{MATERIALS[material][0]} {DEMO_NOTE}",
                care="Деликатная стирка при 30 °C. (демо)" if material in ("cotton", "linen") else None,
                fit="Прямая" if group in ("top", "suit") else None,
                translations={"tk": {"name": tk}},
                tone=tone,
                is_new=is_new,
                popularity=popularity,
                is_bestseller=popularity >= 140,
                is_featured=recommended,
                prices=prices,
                variants=variants,
                collection_ids=collection_ids,
                requires_marking=False,
            ),
            SEED,
        )
        product.is_demo = True
        product.created_at = datetime.now(UTC) - timedelta(days=200 - popularity)
        for n in range(2 if index % 3 else 1):
            media = await store_image(
                session,
                placeholder_png(sku, tone, n),
                "image/png",
                filename=f"{sku}-{n}.png",
                alt=ru,
                uploaded_by=None,
                is_demo=True,
            )
            await admin_service.attach_image(session, product, media.id, alt=ru, color_code=None, is_primary=n == 0)
        await admin_service.set_status(session, product, ProductStatus.published, SEED)
        await session.flush()
        print(f"  product {sku} {ru}")


async def seed_checkout_config(session) -> None:  # type: ignore[no-untyped-def]
    mock = get_settings().payment_mock_enabled
    shipping = [
        (
            "RU",
            "courier",
            "manual",
            "Курьерская доставка",
            "Kurýer arkaly eltip bermek",
            "Стоимость и сроки — по тарифам магазина, подтверждаются после оформления",
            True,
            None,
            None,
        ),
        (
            "RU",
            "pickup_point",
            "cdek",
            "Пункт выдачи",
            "Bermek nokady",
            "Подключается для рынка России",
            False,
            None,
            None,
        ),
        (
            "TM",
            "courier",
            "manual",
            "Курьерская доставка",
            "Kurýer arkaly eltip bermek",
            "Стоимость и сроки — по тарифам магазина, подтверждаются после оформления",
            True,
            None,
            None,
        ),
        (
            "TM",
            "pickup",
            "pickup",
            "Самовывоз из магазина",
            "Dükandan alyp gitmek",
            "Адреса магазинов подключаются из настроек",
            False,
            0,
            None,
        ),
        (
            "TM",
            "service",
            "manual",
            "Служба доставки",
            "Eltip beriş gullugy",
            "Партнёр и условия задаются в настройках",
            True,
            None,
            "Партнёр доставки не подключён",
        ),
    ]
    for order, (market, code, provider, ru, tk, desc, requires_address, price, reason) in enumerate(shipping):
        await get_or_create(
            session,
            ShippingMethod,
            {"market": market, "code": code},
            provider=provider,
            title=ru,
            description=desc,
            translations={"tk": {"title": tk}},
            requires_address=requires_address,
            price_amount=price,
            unavailable_reason=reason,
            sort_order=order,
        )
    payments = [
        ("RU", "card_on_delivery", "card_on_delivery", "offline", "Картой при получении", "Alanyňyzda kart bilen"),
        (
            "RU",
            "online",
            "online",
            "mock" if mock else "yookassa",
            "Онлайн-оплата картой (ТЕСТОВЫЙ РЕЖИМ)" if mock else "Онлайн-оплата картой",
            "Kart bilen onlaýn töleg",
        ),
        ("TM", "cash", "cash_on_delivery", "offline", "Наличными при получении", "Alanyňyzda nagt"),
        ("TM", "card_on_delivery", "card_on_delivery", "offline", "Картой при получении", "Alanyňyzda kart bilen"),
        ("TM", "online", "online", "yookassa", "Онлайн-оплата картой", "Kart bilen onlaýn töleg"),
    ]
    for order, (market, code, kind, provider, ru, tk) in enumerate(payments):
        await get_or_create(
            session,
            PaymentMethod,
            {"market": market, "code": code},
            kind=kind,
            provider=provider,
            title=ru,
            translations={"tk": {"title": tk}},
            sort_order=order,
        )


async def seed_content(session) -> None:  # type: ignore[no-untyped-def]
    hero_exists = await session.scalar(select(Banner.id).where(Banner.placement == "home_hero").limit(1))
    hero_media = (
        None
        if hero_exists
        else await store_image(
            session, placeholder_png("HERO", "#C9B99E", 0), "image/png", folder="banners", is_demo=True, alt="SKOS"
        )
    )
    await get_or_create(
        session,
        Banner,
        {"placement": "home_hero", "title": "Хороший стиль должен быть доступен каждому"},
        subtitle="Современная мужская одежда на каждый день",
        cta_label="В каталог",
        link_url="/catalog",
        image_id=hero_media.id if hero_media else None,
        is_published=True,
        translations={"tk": {"title": "Gowy stil hemmeler üçin elýeterli bolmaly", "ctaLabel": "Kataloga"}},
    )
    await get_or_create(
        session,
        Banner,
        {"placement": "home_promo", "title": "Новая коллекция (демо)"},
        subtitle="Лён и хлопок для тёплого сезона",
        cta_label="Смотреть",
        link_url="/catalog?collection=letnyaya-kollektsiya",
        is_published=True,
    )
    blocks = [
        ("categories", "Категории", {}),
        ("product_carousel", "Новинки", {"source": "new", "limit": 8}),
        ("featured_collection", "Рекомендуем", {"source": "collection", "collection": "recommended", "limit": 8}),
        ("about", "О бренде SKOS", {"pageSlug": "about"}),
        ("product_carousel", "Популярное", {"source": "popular", "limit": 8}),
    ]
    for order, (type_, title, settings) in enumerate(blocks):
        await get_or_create(session, HomeBlock, {"type": type_, "title": title}, settings=settings, sort_order=order)
    await get_or_create(
        session,
        ContentPage,
        {"slug": "about"},
        title="О бренде",
        status="published",
        intro="Хороший стиль должен быть доступен каждому.",
        sections=ABOUT_SECTIONS,
        published_at=datetime.now(UTC),
    )
    for slug, title in PLACEHOLDER_PAGES.items():
        await get_or_create(
            session,
            ContentPage,
            {"slug": slug},
            title=title,
            status="placeholder",
            show_seller_details=slug in ("contacts", "terms", "privacy"),
            sections=[
                {
                    "heading": "Черновик",
                    "paragraphs": [
                        "Раздел ещё не заполнен. Текст должен быть подготовлен и проверен юристом до запуска продаж."
                    ],
                }
            ],
        )
    for order, (q, a) in enumerate(
        [
            ("Как выбрать размер?", "Ориентируйтесь на таблицу размеров в карточке товара. (демо)"),
            ("Можно ли оформить заказ без регистрации?", "Да, гостевое оформление доступно. (демо)"),
            ("Как отследить заказ?", "Статус заказа доступен по ссылке из письма или в личном кабинете. (демо)"),
        ]
    ):
        await get_or_create(session, FaqItem, {"question": q}, answer=a, sort_order=order)
    for kind, title in (
        ("privacy_policy", "Политика конфиденциальности (черновик)"),
        ("personal_data_consent", "Согласие на обработку персональных данных (черновик)"),
        ("terms_of_sale", "Условия продажи / оферта (черновик)"),
        ("marketing_consent", "Согласие на получение рекламных рассылок (черновик)"),
    ):
        await get_or_create(
            session,
            LegalDocument,
            {"kind": kind, "version": "0.1-draft"},
            title=title,
            body="ЧЕРНОВИК. Текст документа должен подготовить и утвердить юрист.",
            is_current=True,
            is_legally_approved=False,
            published_at=datetime.now(UTC),
        )
    await get_or_create(
        session,
        Promotion,
        {"code": "DEMO10"},
        name="Демо: скидка 10%",
        kind="percent",
        value=10,
        per_customer_limit=1,
        usage_limit=1000,
        description="Демонстрационный промокод",
    )
    await get_or_create(
        session,
        Promotion,
        {"code": "DEMO500"},
        name="Демо: 500 ₽ от 5000 ₽",
        kind="fixed",
        value=50000,
        currency="RUB",
        min_order_amount=500000,
        per_customer_limit=1,
        usage_limit=100,
    )


async def seed_orders(session) -> None:  # type: ignore[no-untyped-def]
    from app.modules.orders.models import Order

    if await session.scalar(select(Order.id).where(Order.is_demo.is_(True)).limit(1)):
        return
    ctx = StoreContext(locale="ru", market=MARKETS["RU"])
    product_rows = (
        (await session.scalars(select(Product).where(Product.is_demo.is_(True)).order_by(Product.sku))).unique().all()
    )
    variants = [v for p in product_rows if any(pr.currency == "RUB" for pr in p.prices) for v in p.variants]
    from app.modules.catalog.service import availability

    stock = await availability(session, [v.id for v in variants])
    sellable = [v for v in variants if stock.get(v.id, 0) >= 2]
    plans = [
        ("Иван", "Демо", []),
        ("Пётр", "Демо", [OrderStatus.processing, OrderStatus.packed, OrderStatus.shipped, OrderStatus.delivered]),
        ("Олег", "Демо", [OrderStatus.cancelled]),
    ]
    for n, (first, last, path) in enumerate(plans):
        lines = [{"variantId": str(sellable[(n * 3 + k) % len(sellable)].id), "quantity": 1} for k in range(2)]
        draft = CheckoutDraft(
            lines=lines,
            contact=ContactIn(
                first_name=first, last_name=last, phone=f"+7999000000{n}", email=f"demo.order{n}@example.com"
            ),
            address=AddressIn(
                country="RU", region="msk", city="Москва", address_line="Демо-адрес, д. 1", postal_code="101000"
            ),
            shipping_method_id="courier",
            payment_method_id="card_on_delivery",
            comment="Демо-заказ",
            consents=ConsentsIn(personal_data=True, terms=True, marketing=False),
        )
        result = await checkout.submit(
            session,
            draft,
            ctx,
            idempotency_key=f"demo-seed-order-{n}",
            user=None,
            cart=None,
            client_ip=None,
            user_agent="seed",
        )
        order = await orders.lock_order(session, result.order.id)
        order.is_demo = True
        for target in path:
            await orders.transition(session, order, target, actor=SEED, actor_type=ActorType.admin, comment="демо")
        await session.commit()
        print(f"  order {order.number} → {order.status}")


async def seed_customer(session) -> None:  # type: ignore[no-untyped-def]
    email = "demo.customer@example.com"
    if await session.scalar(select(User.id).where(User.email == email)):
        return
    password = secrets.token_urlsafe(12) + "1a"
    user = User(
        email=email,
        password_hash=hash_password(password),
        first_name="Демо",
        last_name="Покупатель",
        email_verified_at=datetime.now(UTC),
    )
    session.add(user)
    await session.flush()
    session.add(CustomerProfile(user_id=user.id))
    print(f"  demo customer: {email} / {password}  (generated, shown once)")


async def main() -> None:
    settings = get_settings()
    if settings.is_production:
        raise SystemExit("Refusing to seed demo data in production.")
    async with get_sessionmaker()() as session:
        marker = await session.get(StoreSetting, "demo_seed")
        print("Seeding SKOS demo data…")
        guides = await seed_dictionaries(session)
        await seed_catalog(session, guides)
        await seed_checkout_config(session)
        await seed_content(session)
        await seed_customer(session)
        if marker is None:
            session.add(
                StoreSetting(key="demo_seed", value={"seededAt": datetime.now(UTC).isoformat()}, is_public=False)
            )
        await session.commit()
        await seed_orders(session)
    await dispose_engine()
    print("Done.")


if __name__ == "__main__":
    asyncio.run(main())
