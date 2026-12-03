"""The ``process_receipt`` task, run by a real procrastinate worker over an in-memory queue."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

import pytest
from procrastinate import testing
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance import worker
from tesseract_finance.config import get_settings
from tesseract_finance.models import ReceiptStatus, User
from tesseract_finance.storage import LocalStorage
from tests.ocr import FakeOcrEngine
from tests.receipts import add_receipt


async def test_the_task_reads_the_receipt(
    session: AsyncSession,
    storage: LocalStorage,
    storage_dir: Path,
    user_a: User,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    @asynccontextmanager
    async def test_session() -> AsyncIterator[AsyncSession]:
        yield session  # the task's own session would write outside the test's rollback

    engine = FakeOcrEngine("SUMA 25,00")
    monkeypatch.setattr(worker, "get_sessionmaker", lambda: test_session)
    monkeypatch.setattr(worker, "TesseractEngine", lambda: engine)
    monkeypatch.setattr(get_settings(), "storage_dir", storage_dir)
    receipt = await add_receipt(session, storage, user_a, image=b"photo")
    queue = testing.InMemoryConnector()

    with worker.app.replace_connector(queue):
        job_id = await worker.process_receipt.defer_async(receipt_id=str(receipt.id))
        await worker.app.run_worker_async(
            wait=False, concurrency=1, install_signal_handlers=False, listen_notify=False
        )

    assert queue.jobs[job_id]["status"] == "succeeded"
    await session.refresh(receipt)
    assert receipt.status == ReceiptStatus.DONE
    assert receipt.raw_text == "SUMA 25,00"
    assert engine.images == [b"photo"]
