"""DATABASE_URL picks the test database. It defaults to ``tesseract_finance_test`` and is set
before the app reads its settings, so a developer's ``.env`` never points the suite at the
dev database.
"""

import os
import shutil
from collections.abc import AsyncIterator, Awaitable, Callable
from pathlib import Path
from typing import NoReturn

import pytest
from alembic import command
from alembic.config import Config
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.engine import Connection, make_url
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine, AsyncSession, create_async_engine

os.environ.setdefault(
    "DATABASE_URL", "postgresql+psycopg://tf:tf@localhost:5434/tesseract_finance_test"
)

from tesseract_finance.config import get_settings
from tesseract_finance.db import get_session
from tesseract_finance.deps import get_current_user, get_storage
from tesseract_finance.main import create_app
from tesseract_finance.models import User
from tesseract_finance.storage import LocalStorage

ROOT = Path(__file__).resolve().parent.parent


def unavailable(reason: str) -> NoReturn:
    """Skips an OCR test, except where Tesseract has to be there (CI)."""
    if os.environ.get("REQUIRE_TESSERACT") == "1":
        pytest.fail(f"REQUIRE_TESSERACT=1, but {reason}")
    pytest.skip(reason)


def pytest_runtest_setup(item: pytest.Item) -> None:
    if item.get_closest_marker("ocr") and shutil.which("tesseract") is None:
        unavailable("the tesseract binary is missing")


def alembic_config() -> Config:
    cfg = Config(ROOT / "alembic.ini")
    cfg.attributes["configure_logger"] = False
    return cfg


def upgrade_heads(connection: Connection) -> None:
    cfg = alembic_config()
    cfg.attributes["connection"] = connection
    command.upgrade(cfg, "heads")


async def ensure_database(url: str) -> None:
    sa_url = make_url(url)
    name = sa_url.database
    assert name and ("test" in name or "migrate" in name), f"refusing to use {name!r} for tests"
    admin = create_async_engine(sa_url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    try:
        async with admin.connect() as conn:
            query = text("SELECT 1 FROM pg_database WHERE datname = :name")
            if not await conn.scalar(query, {"name": name}):
                await conn.execute(text(f'CREATE DATABASE "{name}"'))
    finally:
        await admin.dispose()


@pytest.fixture(scope="session")
async def engine() -> AsyncIterator[AsyncEngine]:
    url = get_settings().database_url
    await ensure_database(url)
    engine = create_async_engine(url)
    # connect(), not begin(): some of procrastinate's revisions step outside a transaction, which
    # Alembic can only do when it opened that transaction itself. It commits what it applies.
    async with engine.connect() as conn:
        await conn.run_sync(upgrade_heads)
    yield engine
    await engine.dispose()


@pytest.fixture
async def committed_connection(engine: AsyncEngine) -> AsyncIterator[AsyncConnection]:
    async with engine.connect() as connection:
        yield connection


@pytest.fixture
async def session(engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    """``create_savepoint`` turns the app's ``session.commit()`` into a savepoint release,
    so nothing a test writes escapes it.
    """
    async with engine.connect() as conn:
        outer = await conn.begin()
        session = AsyncSession(
            bind=conn, join_transaction_mode="create_savepoint", expire_on_commit=False
        )
        try:
            yield session
        finally:
            await session.close()
            await outer.rollback()


ClientFactory = Callable[..., Awaitable[AsyncClient]]


@pytest.fixture
def storage_dir(tmp_path: Path) -> Path:
    return tmp_path / "receipts"


@pytest.fixture
def storage(storage_dir: Path) -> LocalStorage:
    return LocalStorage(storage_dir)


@pytest.fixture
async def make_client(session: AsyncSession, storage: LocalStorage) -> AsyncIterator[ClientFactory]:
    clients: list[AsyncClient] = []

    async def make(overrides: dict | None = None) -> AsyncClient:
        app = create_app()
        app.dependency_overrides[get_session] = lambda: session
        app.dependency_overrides[get_storage] = lambda: storage
        app.dependency_overrides.update(overrides or {})
        client = AsyncClient(transport=ASGITransport(app=app), base_url="http://test")
        clients.append(client)
        return client

    yield make
    for client in clients:
        await client.aclose()


@pytest.fixture
async def client(make_client: ClientFactory) -> AsyncClient:
    return await make_client()


@pytest.fixture
async def user_a(session: AsyncSession) -> User:
    return await add_user(session, "a@example.com")


@pytest.fixture
async def user_b(session: AsyncSession) -> User:
    return await add_user(session, "b@example.com")


async def add_user(session: AsyncSession, email: str) -> User:
    user = User(email=email)
    session.add(user)
    await session.flush()
    return user


@pytest.fixture
async def api_a(make_client: ClientFactory, user_a: User) -> AsyncClient:
    return await make_client({get_current_user: lambda: user_a})


@pytest.fixture
async def api_b(make_client: ClientFactory, user_b: User) -> AsyncClient:
    return await make_client({get_current_user: lambda: user_b})
