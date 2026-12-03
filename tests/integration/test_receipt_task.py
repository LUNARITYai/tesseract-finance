"""The ``process_receipt`` task, run by a real procrastinate worker over an in-memory queue."""

import datetime as dt
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager
from pathlib import Path

import pytest
from procrastinate import JobContext, testing
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance import worker
from tesseract_finance.config import get_settings
from tesseract_finance.models import Receipt, ReceiptStatus, User
from tesseract_finance.storage import LocalStorage
from tests.ocr import FakeOcrEngine
from tests.receipts import add_receipt


class Wiring:
    """The task's collaborators, replaced: the test's session and storage, and a fake engine."""

    def __init__(self) -> None:
        self.engine = FakeOcrEngine("SUMA 25,00")
        self.queue = testing.InMemoryConnector()

    async def run_worker(self) -> None:
        await worker.app.run_worker_async(
            wait=False, concurrency=1, install_signal_handlers=False, listen_notify=False
        )


@pytest.fixture
def wiring(
    session: AsyncSession, storage_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> Iterator[Wiring]:
    @asynccontextmanager
    async def test_session() -> AsyncIterator[AsyncSession]:
        yield session  # the task's own session would write outside the test's rollback

    wired = Wiring()
    monkeypatch.setattr(worker, "get_sessionmaker", lambda: test_session)
    monkeypatch.setattr(worker, "TesseractEngine", lambda: wired.engine)
    monkeypatch.setattr(get_settings(), "storage_dir", storage_dir)
    with worker.app.replace_connector(wired.queue):
        yield wired


@pytest.fixture
async def receipt(session: AsyncSession, storage: LocalStorage, user_a: User) -> Receipt:
    return await add_receipt(session, storage, user_a, image=b"photo")


async def test_the_task_reads_the_receipt(
    session: AsyncSession, wiring: Wiring, receipt: Receipt
) -> None:
    job_id = await worker.process_receipt.defer_async(receipt_id=str(receipt.id))
    await wiring.run_worker()

    assert wiring.queue.jobs[job_id]["status"] == "succeeded"
    await session.refresh(receipt)
    assert receipt.status == ReceiptStatus.DONE
    assert receipt.raw_text == "SUMA 25,00"
    assert wiring.engine.images == [b"photo"]


def crash() -> None:
    raise RuntimeError("Tesseract crashed")


async def test_a_failing_reading_is_retried_three_times_then_fails(
    session: AsyncSession, wiring: Wiring, receipt: Receipt
) -> None:
    wiring.engine.while_reading = crash
    job_id = await worker.process_receipt.defer_async(receipt_id=str(receipt.id))
    job = wiring.queue.jobs[job_id]
    waits: list[float] = []

    for _ in range(3):
        started = dt.datetime.now(dt.UTC)
        await wiring.run_worker()

        assert job["status"] == "todo"
        waits.append((job["scheduled_at"] - started).total_seconds())
        await session.refresh(receipt)
        assert receipt.status == ReceiptStatus.PENDING
        assert receipt.error == "RuntimeError: Tesseract crashed"
        job["scheduled_at"] = None  # due now
    await wiring.run_worker()

    assert waits == pytest.approx([5, 25, 125], abs=2)
    assert job["status"] == "failed"
    await session.refresh(receipt)
    assert receipt.status == ReceiptStatus.FAILED
    assert receipt.error == "RuntimeError: Tesseract crashed"
    assert len(wiring.engine.images) == 4


async def test_a_job_that_used_up_its_attempts_by_stalling_is_not_read_again(
    session: AsyncSession, wiring: Wiring, receipt: Receipt
) -> None:
    """Retrying a stalled job counts an attempt but ignores ``max_attempts``: a photo that kills
    its worker every time would otherwise be read for ever.
    """
    job_id = await worker.process_receipt.defer_async(receipt_id=str(receipt.id))
    wiring.queue.jobs[job_id]["attempts"] = 4

    await wiring.run_worker()

    assert wiring.engine.images == []
    await session.refresh(receipt)
    assert receipt.status == ReceiptStatus.FAILED
    assert receipt.error == "Reading this Receipt repeatedly stopped the worker"


async def test_the_last_attempt_is_still_read(
    session: AsyncSession, wiring: Wiring, receipt: Receipt
) -> None:
    job_id = await worker.process_receipt.defer_async(receipt_id=str(receipt.id))
    wiring.queue.jobs[job_id]["attempts"] = 3

    await wiring.run_worker()

    await session.refresh(receipt)
    assert receipt.status == ReceiptStatus.DONE


async def test_a_job_of_a_dead_worker_is_run_again(wiring: Wiring) -> None:
    jobs = worker.app.job_manager
    dead, alive = await jobs.register_worker(), await jobs.register_worker()
    stalled_id = await worker.process_receipt.defer_async(receipt_id="stalled")
    await jobs.fetch_job(queues=None, worker_id=dead)
    running_id = await worker.process_receipt.defer_async(receipt_id="running")
    await jobs.fetch_job(queues=None, worker_id=alive)
    wiring.queue.workers[dead] -= dt.timedelta(minutes=1)  # its last heartbeat
    await worker.retry_stalled_jobs.defer_async(timestamp=0)
    sweep = await jobs.fetch_job(queues=None, worker_id=alive)

    await worker.retry_stalled_jobs(
        JobContext(app=worker.app, job=sweep, start_timestamp=0, abort_reason=lambda: None),
        timestamp=0,
    )

    stalled = wiring.queue.jobs[stalled_id]
    assert (stalled["status"], stalled["attempts"]) == ("todo", 1)
    assert wiring.queue.jobs[running_id]["status"] == "doing"


def test_stalled_jobs_are_looked_for_every_minute() -> None:
    crons = {
        periodic.task.name: periodic.cron
        for periodic in worker.app.periodic_registry.periodic_tasks.values()
    }

    assert crons == {"retry_stalled_jobs": "* * * * *"}
