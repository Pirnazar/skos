"""API surface: three independent namespaces + webhooks.

* ``/public``   — storefront data, no auth (guest checkout uses opaque order/cart tokens);
* ``/customer`` — signed-in customer features (customer JWT audience);
* ``/admin``    — store management for the future admin panel (admin JWT audience + RBAC on every route);
* ``/webhooks`` — payment provider notifications (provider-specific authentication).
"""

from __future__ import annotations

from fastapi import APIRouter

from app.api.aliases import me_router
from app.core.config import get_settings
from app.modules.admin.router import router as admin_router
from app.modules.auth.router import customer_router as customer_auth_router
from app.modules.cart.router import public_router as public_cart_router
from app.modules.cart.router import router as customer_cart_router
from app.modules.catalog.router_public import router as public_catalog_router
from app.modules.checkout.router import customer_router as customer_checkout_router
from app.modules.checkout.router import public_router as public_checkout_router
from app.modules.content.router_public import router as public_content_router
from app.modules.payments.router import dev_router, webhook_router
from app.modules.returns.router import customer_router as customer_returns_router
from app.modules.users.router import router as customer_account_router
from app.modules.wardrobe.router import customer_router as customer_wardrobe_router
from app.modules.wardrobe.router import public_router as public_wardrobe_router


def public_api() -> APIRouter:
    router = APIRouter()
    for sub in (
        public_catalog_router,
        public_content_router,
        public_cart_router,
        public_checkout_router,
        public_wardrobe_router,
    ):
        router.include_router(sub)
    return router


def build_api_router() -> APIRouter:
    api = APIRouter()
    api.include_router(public_api(), prefix="/public")
    # Same handlers at the paths the existing frontend already calls (frontend/src/infrastructure/api/adapters.ts).
    api.include_router(public_api(), prefix="/storefront", include_in_schema=False)
    api.include_router(me_router)

    customer = APIRouter(prefix="/customer")
    for sub in (
        customer_auth_router,
        customer_account_router,
        customer_cart_router,
        customer_checkout_router,
        customer_returns_router,
        customer_wardrobe_router,
    ):
        customer.include_router(sub)
    api.include_router(customer)

    api.include_router(admin_router, prefix="/admin")
    api.include_router(webhook_router)
    settings = get_settings()
    if settings.app_env in ("development", "test") and settings.payment_mock_enabled:
        api.include_router(dev_router)
    return api
