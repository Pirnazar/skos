from __future__ import annotations

from pydantic import Field

from app.core.schemas import CamelModel, Money
from app.modules.cart.schemas import CartLineIn, CartValidationOut, PromoOut


class ContactIn(CamelModel):
    first_name: str = Field("", max_length=200)
    last_name: str = Field("", max_length=200)
    phone: str = Field("", max_length=40)
    email: str = Field("", max_length=320)


class AddressIn(CamelModel):
    country: str = Field("", max_length=2)
    region: str = Field("", max_length=32)
    city: str = Field("", max_length=200)
    address_line: str = Field("", max_length=400)
    postal_code: str = Field("", max_length=20)
    pickup_point_id: str | None = Field(None, max_length=80)


class ConsentsIn(CamelModel):
    personal_data: bool = False
    terms: bool = False
    marketing: bool = Field(False, description="Отдельное согласие на рекламу; по умолчанию не отмечено")


class CheckoutDraft(CamelModel):
    """Contract §5 CheckoutDraft. ``lines`` may be omitted to check out the server-side cart."""

    lines: list[CartLineIn] | None = Field(None, max_length=50)
    contact: ContactIn
    address: AddressIn
    shipping_method_id: str = Field("", max_length=40)
    payment_method_id: str = Field("", max_length=40)
    comment: str = Field("", max_length=2000)
    promo_code: str | None = Field(None, max_length=40)
    consents: ConsentsIn

    model_config = {
        "json_schema_extra": {
            "examples": [
                {
                    "lines": [{"variantId": "0b0f6f3e-5a39-4c55-9a43-1f1f0f1d2a11", "quantity": 1}],
                    "contact": {
                        "firstName": "Иван",
                        "lastName": "Петров",
                        "phone": "+79991234567",
                        "email": "ivan@example.com",
                    },
                    "address": {
                        "country": "RU",
                        "region": "msk",
                        "city": "Москва",
                        "addressLine": "ул. Тверская, д. 1, кв. 1",
                        "postalCode": "125009",
                    },
                    "shippingMethodId": "courier",
                    "paymentMethodId": "card_on_delivery",
                    "comment": "",
                    "consents": {"personalData": True, "terms": True, "marketing": False},
                }
            ]
        }
    }


class PreviewRequest(CamelModel):
    lines: list[CartLineIn] | None = Field(None, max_length=50)
    shipping_method_id: str | None = Field(None, max_length=40)
    region: str | None = Field(None, max_length=32)
    promo_code: str | None = Field(None, max_length=40)


class PreviewOut(CamelModel):
    cart: CartValidationOut
    subtotal: Money | None
    discount: Money | None = None
    promo: PromoOut | None = None
    shipping: Money | None
    shipping_is_final: bool
    total: Money | None


class PaymentMethodOut(CamelModel):
    id: str
    kind: str
    title: str
    description: str = ""
    is_available: bool
    unavailable_reason: str | None = None
    shipping_method_ids: list[str] | None = None


class PaymentStartOut(CamelModel):
    redirect_url: str | None
    status: str
