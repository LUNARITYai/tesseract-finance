from datetime import timedelta

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from tesseract_finance.db import get_engine


async def test_timestamps_are_read_in_utc_whatever_the_server_zone(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("PGOPTIONS", "-c timezone=Europe/Warsaw")
    app_engine = get_engine.__wrapped__()

    try:
        async with app_engine.connect() as connection:
            read = await connection.scalar(text("SELECT timestamptz '2026-01-01 12:00:00+00'"))
    finally:
        await app_engine.dispose()

    assert read.utcoffset() == timedelta(0)
