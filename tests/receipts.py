"""Putting Receipts in place for tests, and looking at what they left behind."""

import datetime as dt
import uuid
from pathlib import Path
from typing import Any

from httpx import AsyncClient, Response
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance.models import Receipt, User
from tesseract_finance.storage import LocalStorage

URL = "/api/v1/receipts"


async def upload(
    api: AsyncClient, data: bytes, name: str = "photo.png", content_type: str = "image/png"
) -> Response:
    return await api.post(URL, files={"file": (name, data, content_type)})


def stored_files(storage_dir: Path) -> list[str]:
    return sorted(
        str(path.relative_to(storage_dir)) for path in storage_dir.rglob("*") if path.is_file()
    )


class StorageThatCannotDelete(LocalStorage):
    async def delete(self, key: str) -> None:
        raise PermissionError(key)


async def add_receipt_row(session: AsyncSession, user: User, **columns: Any) -> Receipt:
    """A Receipt written directly, with no stored photo and no job."""
    receipt_id = uuid.uuid4()
    receipt = Receipt(
        id=receipt_id,
        user_id=user.id,
        file_path=f"{user.id}/{receipt_id}.png",
        content_type="image/png",
        **columns,
    )
    session.add(receipt)
    await session.commit()
    return receipt


async def add_receipt(
    session: AsyncSession,
    storage: LocalStorage,
    user: User,
    image: bytes,
    uploaded_at: dt.datetime | None = None,
) -> Receipt:
    """A Receipt as an upload leaves it: the row and its stored photo, but no job."""
    created_at = uploaded_at or dt.datetime(2026, 11, 24, 12, tzinfo=dt.UTC)
    receipt = await add_receipt_row(session, user, created_at=created_at)
    await storage.save(receipt.file_path, image)
    return receipt
