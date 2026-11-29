"""Test harness: real PostgreSQL (separate ``skos_test`` database), schema created by Alembic migrations,
tables truncated between tests. Business-critical scenarios run real transactions — no DB mocks."""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

_BASE_URL = os.environ.get("DATABASE_URL", "postgresql+asyncpg://skos:skos@localhost:5432/skos")
TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL") or _BASE_URL.rsplit("/", 1)[0] + "/skos_test"
os.environ.update(
    APP_ENV="test",
    DATABASE_URL=TEST_DATABASE_URL,
    DEFAULT_MARKET="RU",
    ENABLED_MARKETS="RU,TM",
    STORAGE_BACKEND="memory",
    RATE_LIMIT_BACKEND="memory",
    RATE_LIMIT_ENABLED="false",
    PAYMENT_MOCK_ENABLED="true",
    EMAIL_BACKEND="disabled",
    SECRET_KEY="test-secret-key-0123456789-abcdefghijklmnopqrstuvwxyz",
    LOG_JSON="false",
    LOG_LEVEL="WARNING",
    YOOKASSA_SHOP_ID="",
    YOOKASSA_SECRET_KEY="",
    TRY_ON_EXECUTOR="inline",
    FASHN_API_KEY="",
)

import asyncpg  # noqa: E402
import pytest  # noqa: E402
from httpx import ASGITransport, AsyncClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
KEEP_TABLES = {
    "alembic_version",
    "roles",
    "permissions",
    "role_permissions",
    "warehouses",
    "store_settings",
    "merchant_legal_profiles",
}


def _dsn(url: str) -> str:
    return url.replace("postgresql+asyncpg://", "postgresql://")


async def _ensure_database(url: str, *, recreate: bool = False) -> None:
    base, name = _dsn(url).rsplit("/", 1)
    conn = await asyncpg.connect(f"{base}/postgres")
    try:
        if recreate:
            await conn.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
        if not await conn.fetchval("SELECT 1 FROM pg_database WHERE datname = $1", name):
            await conn.execute(f'CREATE DATABASE "{name}"')
    finally:
        await conn.close()


def run_alembic(*args: str, database_url: str = TEST_DATABASE_URL) -> subprocess.CompletedProcess:
    env = {**os.environ, "DATABASE_URL": database_url}
    return subprocess.run(
        [sys.executable, "-m", "alembic", *args], cwd=ROOT, env=env, capture_output=True, text=True, check=False
    )


_SETTINGS_SNAPSHOT: list = []


@pytest.fixture(scope="session", autouse=True)
async def database():
    # Fresh database every run: the schema is built purely by Alembic migrations.
    await _ensure_database(TEST_DATABASE_URL, recreate=True)
    result = run_alembic("upgrade", "head")
    assert result.returncode == 0, result.stderr
    conn = await asyncpg.connect(_dsn(TEST_DATABASE_URL))
    try:
        rows = await conn.fetch("SELECT key, value::text AS value, is_public FROM store_settings")
        _SETTINGS_SNAPSHOT[:] = [tuple(r) for r in rows]
    finally:
        await conn.close()
    yield
    from app.db.session import dispose_engine

    await dispose_engine()


@pytest.fixture(autouse=True)
async def clean_db(database):
    from app.core.rate_limit import get_backend
    from app.db.session import get_sessionmaker
    from app.integrations.payments import mock

    async with get_sessionmaker()() as session:
        tables = (
            (await session.execute(text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'"))).scalars().all()
        )
        to_truncate = [t for t in tables if t not in KEEP_TABLES]
        await session.execute(text(f"TRUNCATE {', '.join(to_truncate)} RESTART IDENTITY CASCADE"))
        # store_settings references users (updated_by) and is emptied by CASCADE: restore reference values.
        await session.execute(text("DELETE FROM store_settings"))
        for key, value, is_public in _SETTINGS_SNAPSHOT:
            await session.execute(
                text("INSERT INTO store_settings (key, value, is_public) VALUES (:k, CAST(:v AS jsonb), :p)"),
                {"k": key, "v": value, "p": is_public},
            )
        await session.commit()
    mock._STATE.clear()
    backend = get_backend()
    if hasattr(backend, "reset"):
        backend.reset()
    yield


@pytest.fixture(scope="session")
def app():
    from app.main import create_app

    return create_app()


@pytest.fixture
async def client(app):
    async with AsyncClient(transport=ASGITransport(app=app, client=("127.0.0.1", 50000)), base_url="http://test") as c:
        yield c


@pytest.fixture
async def session():
    from app.db.session import get_sessionmaker

    async with get_sessionmaker()() as s:
        yield s


@pytest.fixture
async def store(session):
    """A small published catalog + checkout configuration."""
    from tests.factories import build_store

    return await build_store(session)
