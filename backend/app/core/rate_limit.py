"""Fixed-window rate limiting backed by Redis (in-memory backend for tests/local runs)."""

import hmac
import time
from collections import defaultdict
from typing import Protocol

from fastapi import Request

from app.core.config import get_settings
from app.core.errors import RateLimited


class RateLimitBackend(Protocol):
    async def hit(self, key: str, window_seconds: int) -> int: ...


class MemoryBackend:
    def __init__(self) -> None:
        self._counters: dict[str, tuple[int, float]] = defaultdict(lambda: (0, 0.0))

    async def hit(self, key: str, window_seconds: int) -> int:
        count, reset_at = self._counters[key]
        now = time.monotonic()
        if now >= reset_at:
            count, reset_at = 0, now + window_seconds
        count += 1
        self._counters[key] = (count, reset_at)
        return count

    def reset(self) -> None:
        self._counters.clear()


class RedisBackend:
    def __init__(self, url: str) -> None:
        from redis.asyncio import from_url

        self._redis = from_url(url, encoding="utf-8", decode_responses=True)

    async def hit(self, key: str, window_seconds: int) -> int:
        bucket = int(time.time() // window_seconds)
        redis_key = f"rl:{key}:{bucket}"
        async with self._redis.pipeline(transaction=True) as pipe:
            pipe.incr(redis_key)
            pipe.expire(redis_key, window_seconds + 1)
            count, _ = await pipe.execute()
        return int(count)


_backend: RateLimitBackend | None = None


def get_backend() -> RateLimitBackend:
    global _backend
    if _backend is None:
        settings = get_settings()
        _backend = MemoryBackend() if settings.rate_limit_backend == "memory" else RedisBackend(settings.redis_url)
    return _backend


def client_ip(request: Request) -> str:
    # Uvicorn runs with --proxy-headers and a trusted-proxy allowlist, so request.client is the real client.
    return request.client.host if request.client else "unknown"


def is_trusted_storefront(request: Request) -> bool:
    """The Next.js BFF proves itself with X-Storefront-Key (server-to-server, never sent from browsers)."""
    expected = get_settings().storefront_api_key
    presented = request.headers.get("x-storefront-key", "")
    return bool(expected) and hmac.compare_digest(presented.encode(), expected.encode())


def end_user_ip(request: Request) -> str:
    """Address of the actual shopper (for consent records and sessions), honouring a trusted BFF's X-Client-IP."""
    if is_trusted_storefront(request):
        forwarded = request.headers.get("x-client-ip", "").strip()[:64]
        if forwarded:
            return forwarded
    return client_ip(request)


def rate_limit_identity(request: Request) -> str | None:
    """Who is being limited. ``None`` means "do not limit here".

    All storefront traffic reaches the API from the BFF's address, so per-IP limits would throttle every shopper
    at once. A trusted BFF may name the end user's address in X-Client-IP; without it the BFF's own per-IP limits
    apply and the API does not limit again.
    """
    if is_trusted_storefront(request):
        forwarded = request.headers.get("x-client-ip", "").strip()[:64]
        return f"bff:{forwarded}" if forwarded else None
    return client_ip(request)


class RateLimit:
    """FastAPI dependency: ``Depends(RateLimit("login", 10, 60))`` — 10 requests per 60 s per IP."""

    def __init__(self, name: str, limit: int, window_seconds: int) -> None:
        self.name = name
        self.limit = limit
        self.window_seconds = window_seconds

    async def __call__(self, request: Request) -> None:
        if not get_settings().rate_limit_enabled:
            return
        identity = rate_limit_identity(request)
        if identity is not None:
            await enforce(f"{self.name}:{identity}", self.limit, self.window_seconds)


async def enforce(key: str, limit: int, window_seconds: int) -> None:
    if not get_settings().rate_limit_enabled:
        return
    count = await get_backend().hit(key, window_seconds)
    if count > limit:
        raise RateLimited("Слишком много запросов, попробуйте позже", headers={"Retry-After": str(window_seconds)})
