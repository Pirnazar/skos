"""Unified error model.

Every 4xx/5xx response has the body agreed with the frontend (API_CONTRACT.md §1.1):
    {"error": {"code": "...", "message": "...", "fieldErrors": {...}, "details": ...}}
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger("skos.errors")


class AppError(Exception):
    status_code = 400
    code = "bad_request"

    def __init__(
        self,
        message: str | None = None,
        *,
        code: str | None = None,
        status_code: int | None = None,
        field_errors: dict[str, list[str]] | None = None,
        details: Any = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        self.message = message or self.__class__.__doc__ or self.code
        if code:
            self.code = code
        if status_code:
            self.status_code = status_code
        self.field_errors = field_errors
        self.details = details
        self.headers = headers
        super().__init__(self.message)


class NotFoundError(AppError):
    """Сущность не найдена"""

    status_code = 404
    code = "not_found"


class UnauthorizedError(AppError):
    """Требуется авторизация"""

    status_code = 401
    code = "unauthorized"


class ForbiddenError(AppError):
    """Недостаточно прав"""

    status_code = 403
    code = "forbidden"


class ConflictError(AppError):
    """Конфликт состояния"""

    status_code = 409
    code = "conflict"


class ValidationFailed(AppError):
    """Ошибка валидации"""

    status_code = 422
    code = "validation_failed"


class RateLimited(AppError):
    """Слишком много запросов"""

    status_code = 429
    code = "rate_limited"


class NotImplementedYet(AppError):
    """Функция пока недоступна"""

    status_code = 501
    code = "not_implemented"


class IntegrationNotConfigured(AppError):
    """Внешняя интеграция не подключена"""

    status_code = 503
    code = "integration_not_configured"


class IntegrationError(AppError):
    """Ошибка внешней интеграции"""

    status_code = 502
    code = "integration_error"


def error_body(code: str, message: str, field_errors: dict[str, list[str]] | None = None, details: Any = None) -> dict:
    error: dict[str, Any] = {"code": code, "message": message}
    if field_errors:
        error["fieldErrors"] = field_errors
    if details is not None:
        error["details"] = details
    return {"error": error}


def _field_name(loc: tuple[Any, ...]) -> str:
    parts = [str(p) for p in loc if p not in ("body", "query", "path", "header")]
    return ".".join(parts) or "form"


def _code_for_pydantic(error_type: str) -> str:
    if error_type in ("missing",):
        return "required"
    return error_type.split(".")[-1]


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(_: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content=error_body(exc.code, exc.message, exc.field_errors, exc.details),
            headers=exc.headers,
        )

    @app.exception_handler(RequestValidationError)
    async def _validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        field_errors: dict[str, list[str]] = {}
        for err in exc.errors():
            if err.get("type") == "json_invalid":
                return JSONResponse(status_code=400, content=error_body("invalid_json", "Некорректный JSON"))
            name = _field_name(tuple(err.get("loc", ())))
            # Custom validators raise ValueError("<code>") — keep the short code for the frontend.
            if err.get("type") == "value_error":
                code = str(err.get("ctx", {}).get("error", "invalid"))
            else:
                code = _code_for_pydantic(str(err.get("type", "invalid")))
            field_errors.setdefault(name, []).append(code)
        return JSONResponse(
            status_code=422, content=error_body("validation_failed", "Ошибка валидации запроса", field_errors)
        )

    @app.exception_handler(StarletteHTTPException)
    async def _http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = {404: "not_found", 405: "method_not_allowed", 401: "unauthorized", 403: "forbidden"}.get(
            exc.status_code, "http_error"
        )
        return JSONResponse(
            status_code=exc.status_code,
            content=error_body(code, str(exc.detail)),
            headers=getattr(exc, "headers", None),
        )

    @app.exception_handler(Exception)
    async def _unhandled(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("unhandled_error", extra={"path": request.url.path})
        return JSONResponse(status_code=500, content=error_body("internal", "Внутренняя ошибка сервера"))
