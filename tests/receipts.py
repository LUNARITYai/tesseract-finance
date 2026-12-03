"""A Receipt as an upload leaves it: the row and its stored photo."""

import datetime as dt
import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance.models import Receipt, User
from tesseract_finance.storage import LocalStorage


async def add_receipt(
    session: AsyncSession,
    storage: LocalStorage,
    user: User,
    image: bytes,
    uploaded_at: dt.datetime | None = None,
) -> Receipt:
    receipt_id = uuid.uuid4()
    receipt = Receipt(
        id=receipt_id,
        user_id=user.id,
        file_path=f"{user.id}/{receipt_id}.png",
        content_type="image/png",
        created_at=uploaded_at or dt.datetime(2026, 11, 24, 12, tzinfo=dt.UTC),
    )
    await storage.save(receipt.file_path, image)
    session.add(receipt)
    await session.commit()
    return receipt
