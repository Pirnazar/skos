from __future__ import annotations

import uuid
from dataclasses import dataclass, field

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import hash_password
from app.modules.admin.audit import Actor
from app.modules.catalog import admin_service
from app.modules.catalog.admin_schemas import PriceIn, ProductCreate, VariantIn
from app.modules.catalog.models import Category, Collection, Color, Material, ProductStatus, ProductType, Size
from app.modules.payments.models import PaymentMethod
from app.modules.shipping.models import ShippingMethod
from app.modules.users.models import Role, User

SEED = Actor(user_id=None, email="tests")
PASSWORD = "Str0ngPassw0rd"


@dataclass
class Store:
    tee_id: uuid.UUID
    shirt_id: uuid.UUID
    draft_id: uuid.UUID
    variants: dict[str, str] = field(default_factory=dict)  # "tee-black-M" -> variant id
    category_ids: dict[str, uuid.UUID] = field(default_factory=dict)


async def build_store(session: AsyncSession) -> Store:
    for i, (code, name, hex_, sku) in enumerate(
        [("black", "Чёрный", "#000000", "BLK"), ("white", "Белый", "#FFFFFF", "WHT")]
    ):
        session.add(
            Color(
                code=code, name=name, hex=hex_, sku_code=sku, sort_order=i, translations={"tk": {"name": f"{name}-tk"}}
            )
        )
    for i, code in enumerate(["S", "M", "L"]):
        session.add(Size(code=code, label=code, group="top", sort_order=i))
    session.add_all(
        [
            Material(code="cotton", name="Хлопок"),
            Material(code="linen", name="Лён"),
            ProductType(code="tee", name="Футболка"),
            ProductType(code="shirt", name="Рубашка"),
        ]
    )
    tees = Category(slug="tees", name="Футболки", sort_order=1, translations={"tk": {"name": "Futbolkalar"}})
    shirts = Category(slug="shirts", name="Рубашки", sort_order=2)
    session.add_all([tees, shirts, Collection(slug="recommended", name="Рекомендуем")])
    await session.flush()

    tee = await admin_service.create_product(
        session,
        ProductCreate(
            name="Футболка базовая",
            sku="T-001",
            category_id=tees.id,
            material_code="cotton",
            product_type_code="tee",
            description="Базовая футболка из хлопка",
            prices=[PriceIn(currency="RUB", amount=200000), PriceIn(currency="TMT", amount=15000)],
            variants=[
                VariantIn(color_code="black", size_code="M", initial_stock=5),
                VariantIn(color_code="black", size_code="L", initial_stock=1),
                VariantIn(color_code="white", size_code="M", initial_stock=0),
            ],
            is_new=True,
            popularity=10,
        ),
        SEED,
    )
    shirt = await admin_service.create_product(
        session,
        ProductCreate(
            name="Рубашка льняная",
            sku="S-001",
            category_id=shirts.id,
            material_code="linen",
            product_type_code="shirt",
            prices=[PriceIn(currency="RUB", amount=500000, compare_at_amount=600000)],
            variants=[
                VariantIn(color_code="white", size_code="L", initial_stock=3),
                VariantIn(color_code="black", size_code="M", initial_stock=2),
            ],
            popularity=5,
        ),
        SEED,
    )
    draft = await admin_service.create_product(
        session,
        ProductCreate(
            name="Черновик",
            sku="D-001",
            category_id=tees.id,
            prices=[PriceIn(currency="RUB", amount=100000)],
            variants=[VariantIn(color_code="black", size_code="S", initial_stock=10)],
        ),
        SEED,
    )
    for product in (tee, shirt):
        await admin_service.set_status(session, product, ProductStatus.published, SEED)

    session.add_all(
        [
            ShippingMethod(
                code="courier",
                market="RU",
                provider="manual",
                title="Курьер",
                requires_address=True,
                price_amount=30000,
                free_from_amount=1_000_000,
            ),
            ShippingMethod(
                code="pickup", market="RU", provider="pickup", title="Самовывоз", requires_address=False, price_amount=0
            ),
            ShippingMethod(code="cdek", market="RU", provider="cdek", title="СДЭК", requires_address=False),
            PaymentMethod(
                code="card_on_delivery",
                market="RU",
                kind="card_on_delivery",
                provider="offline",
                title="Картой при получении",
            ),
            PaymentMethod(code="online", market="RU", kind="online", provider="mock", title="Онлайн (тест)"),
            PaymentMethod(code="yookassa", market="RU", kind="online", provider="yookassa", title="ЮKassa"),
        ]
    )
    await session.commit()

    store = Store(
        tee_id=tee.id, shirt_id=shirt.id, draft_id=draft.id, category_ids={"tees": tees.id, "shirts": shirts.id}
    )
    for product, prefix in ((tee, "tee"), (shirt, "shirt"), (draft, "draft")):
        await session.refresh(product, ["variants"])
        for v in product.variants:
            store.variants[f"{prefix}-{v.color.code}-{v.size.code}"] = str(v.id)
    return store


async def create_staff(session: AsyncSession, email: str, roles: list[str]) -> User:
    role_rows = (await session.scalars(select(Role).where(Role.code.in_(roles)))).all()
    user = User(email=email, password_hash=hash_password(PASSWORD), is_staff=True, roles=list(role_rows))
    session.add(user)
    await session.commit()
    return user


async def admin_headers(
    client: AsyncClient, session: AsyncSession, role: str = "super_admin", email: str | None = None
) -> dict[str, str]:
    email = email or f"{role}-{uuid.uuid4().hex[:6]}@staff.example.com"
    await create_staff(session, email, [role])
    r = await client.post("/api/v1/admin/auth/login", json={"email": email, "password": PASSWORD})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['tokens']['accessToken']}"}


async def customer_tokens(client: AsyncClient, email: str | None = None) -> dict:
    email = email or f"buyer-{uuid.uuid4().hex[:6]}@example.com"
    r = await client.post(
        "/api/v1/customer/auth/register",
        json={
            "email": email,
            "password": PASSWORD,
            "firstName": "Иван",
            "lastName": "Петров",
            "consentPersonalData": True,
            "consentMarketing": False,
        },
    )
    assert r.status_code == 201, r.text
    return {**r.json(), "email": email, "headers": {"Authorization": f"Bearer {r.json()['accessToken']}"}}


def draft(
    lines: list[tuple[str, int]],
    *,
    shipping: str = "courier",
    payment: str = "card_on_delivery",
    email: str = "guest@example.com",
    phone: str = "+79991234567",
    promo: str | None = None,
) -> dict:
    body = {
        "lines": [{"variantId": vid, "quantity": qty} for vid, qty in lines],
        "contact": {"firstName": "Анна", "lastName": "Иванова", "phone": phone, "email": email},
        "address": {
            "country": "RU",
            "region": "msk",
            "city": "Москва",
            "addressLine": "ул. Тверская, д. 1",
            "postalCode": "125009",
        },
        "shippingMethodId": shipping,
        "paymentMethodId": payment,
        "comment": "",
        "consents": {"personalData": True, "terms": True, "marketing": False},
    }
    if promo:
        body["promoCode"] = promo
    return body


async def place_order(client: AsyncClient, body: dict, key: str | None = None, headers: dict | None = None):
    return await client.post(
        "/api/v1/public/orders", json=body, headers={"Idempotency-Key": key or uuid.uuid4().hex, **(headers or {})}
    )
