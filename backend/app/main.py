from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.api.router import build_api_router
from app.core.config import get_settings
from app.core.errors import install_error_handlers
from app.core.logging import configure_logging
from app.core.middleware import BodySizeLimitMiddleware, RequestContextMiddleware, SecurityHeadersMiddleware
from app.db.session import dispose_engine, get_sessionmaker

API_DESCRIPTION = """
REST API интернет-магазина мужской одежды **SKOS** («Хороший стиль должен быть доступен каждому»).

* `/api/v1/public/*` — витрина (без авторизации; гостевые заказы — по токену `X-Order-Token`);
* `/api/v1/customer/*` — личный кабинет (Bearer access token покупателя);
* `/api/v1/admin/*` — управление магазином (Bearer access token администратора + RBAC);
* `/api/v1/webhooks/*` — уведомления платёжных провайдеров.

Соглашения: JSON в camelCase, query-параметры в snake_case; деньги — `{"amount": int, "currency": "RUB"}`
в минорных единицах; время — ISO 8601 UTC; язык `?locale=ru|tk`, рынок `?market=RU|TM`.
Ошибки: `{"error": {"code", "message", "fieldErrors"?, "details"?}}`.
"""

OPENAPI_TAGS = [
    {"name": "public: catalog", "description": "Каталог, поиск, фильтры"},
    {"name": "public: content", "description": "Главная, страницы, FAQ, настройки бренда"},
    {"name": "public: cart", "description": "Проверка корзины"},
    {"name": "public: checkout", "description": "Способы доставки/оплаты, гостевое оформление, статус заказа"},
    {"name": "customer: auth"},
    {"name": "customer: account"},
    {"name": "customer: cart"},
    {"name": "customer: checkout & orders"},
    {"name": "customer: returns"},
    {"name": "public: virtual wardrobe", "description": "Примерочная: товары, правила AI-примерки, приватные файлы"},
    {"name": "customer: virtual wardrobe", "description": "Фото, согласие, AI-примерки, сохранённые образы"},
    {"name": "webhooks"},
]


@asynccontextmanager
async def lifespan(_: FastAPI):
    yield
    await dispose_engine()


def create_app() -> FastAPI:
    settings = get_settings()
    configure_logging(settings.log_level, settings.log_json)
    app = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        description=API_DESCRIPTION,
        openapi_tags=OPENAPI_TAGS,
        lifespan=lifespan,
        docs_url="/docs" if settings.api_docs_enabled else None,
        redoc_url="/redoc" if settings.api_docs_enabled else None,
        openapi_url=f"{settings.api_prefix}/openapi.json" if settings.api_docs_enabled else None,
    )
    install_error_handlers(app)

    # Order matters: the outermost middleware is added last.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_allow_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=[
            "Authorization",
            "Content-Type",
            "Idempotency-Key",
            "X-Cart-Token",
            "X-Order-Token",
            "X-Market",
            "Accept-Language",
            "X-Request-ID",
            "X-Storefront-Key",
        ],
        expose_headers=["X-Order-Token", "X-Request-ID", "Retry-After", "Idempotent-Replayed"],
        max_age=600,
    )
    app.add_middleware(
        BodySizeLimitMiddleware,
        default_limit=settings.max_request_body_bytes,
        upload_limit=settings.max_upload_bytes,
        upload_paths=("/admin/media", "/customer/virtual-wardrobe/assets"),
    )
    app.add_middleware(SecurityHeadersMiddleware, hsts=settings.is_production)
    app.add_middleware(RequestContextMiddleware)

    app.include_router(build_api_router(), prefix=settings.api_prefix)

    @app.get("/health/live", include_in_schema=False)
    async def live() -> dict:
        return {"status": "ok"}

    @app.get("/health/ready", include_in_schema=False)
    async def ready() -> JSONResponse:
        checks: dict[str, str] = {}
        try:
            async with get_sessionmaker()() as session:
                await session.execute(text("SELECT 1"))
            checks["database"] = "ok"
        except Exception:
            checks["database"] = "error"
        if settings.rate_limit_backend == "redis":
            try:
                from redis.asyncio import from_url

                client = from_url(settings.redis_url)
                await client.ping()
                await client.aclose()
                checks["redis"] = "ok"
            except Exception:
                checks["redis"] = "error"
        ok = all(v == "ok" for v in checks.values())
        return JSONResponse({"status": "ok" if ok else "degraded", "checks": checks}, status_code=200 if ok else 503)

    return app


app = create_app()
