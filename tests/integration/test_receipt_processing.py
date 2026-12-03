"""The receipt processing seam, with a fake OCR engine and a ``tmp_path`` Storage."""

import asyncio
import datetime as dt
import uuid
from collections.abc import Awaitable, Callable
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance.models import Receipt, ReceiptStatus, User
from tesseract_finance.ocr.processing import process_receipt
from tesseract_finance.storage import LocalStorage
from tests.ocr import FakeOcrEngine
from tests.receipts import add_receipt

TEXT = "SKLEP\n23-11-2026\nSUMA PLN 25,00\n"


def final(_: BaseException) -> bool:
    return True


async def test_reading_stores_text_and_extraction_and_marks_done(
    session: AsyncSession, storage: LocalStorage, user_a: User
) -> None:
    receipt = await add_receipt(session, storage, user_a, image=b"the photo")
    engine = FakeOcrEngine(TEXT, word_confidences=[90.0, -1, 80.0, -1])

    await process_receipt(session, storage, engine, receipt.id, final)

    await session.refresh(receipt)
    assert engine.images == [b"the photo"]
    assert receipt.status == ReceiptStatus.DONE
    assert receipt.raw_text == TEXT
    assert receipt.error is None
    assert receipt.ocr_metadata == {
        "engine": "fake",
        "engine_version": "1.2.3",
        "languages": "pol+eng",
        "mean_word_confidence": 85.0,
        "extraction": {"amount": "25.00", "currency": "PLN", "date": "2026-11-23"},
        "extractor_version": 1,
    }


def during_reading(action: Callable[[], Awaitable[None]]) -> Callable[[], None]:
    """Runs ``action`` on the test's event loop while the engine is busy in its thread."""
    loop = asyncio.get_running_loop()
    return lambda: asyncio.run_coroutine_threadsafe(action(), loop).result(timeout=5)


async def test_receipt_is_committed_as_processing_while_it_is_read(
    session: AsyncSession, storage: LocalStorage, user_a: User
) -> None:
    receipt = await add_receipt(session, storage, user_a, image=b"photo")
    seen: list[tuple[bool, str]] = []

    async def look() -> None:
        open_transaction = session.in_transaction()
        query = select(Receipt.status).where(Receipt.id == receipt.id)
        seen.append((open_transaction, await session.scalar(query)))

    engine = FakeOcrEngine(TEXT, while_reading=during_reading(look))

    await process_receipt(session, storage, engine, receipt.id, final)

    assert seen == [(False, "processing")]


async def test_empty_text_is_done_with_an_empty_extraction(
    session: AsyncSession, storage: LocalStorage, user_a: User
) -> None:
    receipt = await add_receipt(session, storage, user_a, image=b"blank")

    await process_receipt(session, storage, FakeOcrEngine(""), receipt.id, final)

    await session.refresh(receipt)
    assert receipt.status == ReceiptStatus.DONE
    assert receipt.raw_text == ""
    assert receipt.error is None
    assert receipt.ocr_metadata["mean_word_confidence"] is None
    assert receipt.ocr_metadata["extraction"] == {"amount": None, "currency": None, "date": None}


async def test_dates_are_judged_against_the_upload_day_not_the_reading_day(
    session: AsyncSession, storage: LocalStorage, user_a: User
) -> None:
    uploaded_at = dt.datetime(2026, 11, 1, 12, tzinfo=dt.UTC)
    receipt = await add_receipt(session, storage, user_a, b"photo", uploaded_at)

    await process_receipt(session, storage, FakeOcrEngine("23-11-2026"), receipt.id, final)

    await session.refresh(receipt)
    assert receipt.ocr_metadata["extraction"]["date"] is None


async def test_receipt_deleted_before_reading_is_left_alone(
    session: AsyncSession, storage: LocalStorage
) -> None:
    engine = FakeOcrEngine(TEXT)

    await process_receipt(session, storage, engine, uuid.uuid4(), final)

    assert engine.images == []


async def delete(session: AsyncSession, storage: LocalStorage, receipt: Receipt) -> None:
    """What deleting a Receipt does: the row first, then the photo."""
    await session.delete(receipt)
    await session.commit()
    await storage.delete(receipt.file_path)


async def test_receipt_deleted_while_it_is_read_ends_quietly(
    session: AsyncSession, storage: LocalStorage, user_a: User
) -> None:
    receipt = await add_receipt(session, storage, user_a, image=b"photo")
    engine = FakeOcrEngine(
        TEXT, while_reading=during_reading(lambda: delete(session, storage, receipt))
    )

    await process_receipt(session, storage, engine, receipt.id, final)

    assert await session.scalar(select(func.count()).select_from(Receipt)) == 0


class DeletedBeforeThePhotoIsOpened(LocalStorage):
    def __init__(self, root: Path, delete_receipt: Callable[[], Awaitable[None]]) -> None:
        super().__init__(root)
        self.delete_receipt = delete_receipt

    async def open(self, key: str) -> bytes:
        await self.delete_receipt()
        return await super().open(key)


async def test_receipt_deleted_before_its_photo_is_opened_ends_quietly(
    session: AsyncSession, storage: LocalStorage, storage_dir: Path, user_a: User
) -> None:
    receipt = await add_receipt(session, storage, user_a, image=b"photo")
    racing = DeletedBeforeThePhotoIsOpened(storage_dir, lambda: delete(session, storage, receipt))
    engine = FakeOcrEngine(TEXT)

    await process_receipt(session, racing, engine, receipt.id, final)

    assert engine.images == []
