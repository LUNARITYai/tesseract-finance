"""Reading one Receipt: the worker's job, free of the job queue.

A job names only a Receipt and acts for no user, so the queries here filter by Receipt id alone.
It is the one exception to filtering every query by ``user_id``.
"""

import asyncio
import datetime as dt
import logging
import uuid
from collections.abc import Callable
from statistics import fmean
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance.models import UNFINISHED_STATUSES, Receipt, ReceiptStatus
from tesseract_finance.ocr.engine import OcrEngine, OcrReading, UndecodableImageError
from tesseract_finance.ocr.extractor import EXTRACTOR_VERSION, extract
from tesseract_finance.ocr.metadata import OcrMetadata
from tesseract_finance.storage import Storage

# Given what the reading failed with, says whether it will not be tried again.
FinalAttempt = Callable[[BaseException], bool]

MISSING_IMAGE = "The stored image is missing"
UNDECODABLE_IMAGE = "The image could not be decoded"
KEEPS_STOPPING_WORKER = "Reading this Receipt repeatedly stopped the worker"
ENDED_WITHOUT_RESULT = "Reading this Receipt ended without a result"
MAX_ERROR_LENGTH = 500
UNFINISHED = Receipt.status.in_(UNFINISHED_STATUSES)

logger = logging.getLogger(__name__)


async def read_receipt(
    session: AsyncSession,
    storage: Storage,
    engine: OcrEngine,
    receipt_id: uuid.UUID,
    final_attempt: FinalAttempt,
) -> None:
    """Reads the Receipt, moving it from ``processing`` to ``done``, or to ``failed`` if its photo
    is hopeless, committing each step. Any other error is raised again, after the Receipt is put
    back to ``pending``, or to ``failed`` if ``final_attempt`` says no retry will follow. A
    Receipt deleted before or during the reading is not an error.
    """
    try:
        await _read(session, storage, engine, receipt_id)
    # BaseException: a worker shutting down cancels the job, and CancelledError must not leave
    # the Receipt ``processing``. procrastinate retries it by the same strategy.
    except BaseException as exc:
        status = ReceiptStatus.FAILED if final_attempt(exc) else ReceiptStatus.PENDING
        try:
            await session.rollback()
            await _write(session, receipt_id, status=status, error=_describe(exc))
        except Exception:
            # The database may be what failed. The reading's own error is the one to raise.
            logger.exception("Could not record the failed reading of Receipt %s", receipt_id)
        raise


async def unfinished(session: AsyncSession) -> list[uuid.UUID]:
    """The Receipts still ``pending`` or ``processing``."""
    return list(await session.scalars(select(Receipt.id).where(UNFINISHED)))


async def abandon(session: AsyncSession, receipt_id: uuid.UUID, reason: str) -> None:
    """Gives up on a Receipt without reading it: ``failed``, unless it is already finished."""
    await _write(session, receipt_id, status=ReceiptStatus.FAILED, error=reason)


async def _read(
    session: AsyncSession, storage: Storage, engine: OcrEngine, receipt_id: uuid.UUID
) -> None:
    claimed = await session.execute(
        update(Receipt)
        .where(Receipt.id == receipt_id, UNFINISHED)
        .values(status=ReceiptStatus.PROCESSING)
        .returning(Receipt.file_path, Receipt.created_at)
    )
    receipt = claimed.one_or_none()
    if receipt is None:
        return  # deleted, or already finished by a run whose job then stalled
    await session.commit()  # visible to polling, and no transaction stays open while reading

    try:
        image = await storage.open(receipt.file_path)
    except FileNotFoundError:
        # Nothing to retry. If the Receipt was just deleted, the photo went with it and this
        # writes nothing.
        await _write(session, receipt_id, status=ReceiptStatus.FAILED, error=MISSING_IMAGE)
        return
    try:
        reading = await asyncio.to_thread(engine.read, image)
    except UndecodableImageError:
        await _write(session, receipt_id, status=ReceiptStatus.FAILED, error=UNDECODABLE_IMAGE)
        return
    metadata = await asyncio.to_thread(_metadata, engine, reading, receipt.created_at)

    await _write(
        session,
        receipt_id,
        status=ReceiptStatus.DONE,
        raw_text=reading.text,
        ocr_metadata=metadata.model_dump(mode="json"),
        error=None,
    )


async def _write(session: AsyncSession, receipt_id: uuid.UUID, **values: Any) -> None:
    """Writes how the reading stands and commits. A deleted or finished Receipt is left alone:
    after a database error on a rerun, even the failure must not overwrite a ``done``.
    """
    query = update(Receipt).where(Receipt.id == receipt_id, UNFINISHED).values(**values)
    await session.execute(query)
    await session.commit()


def _describe(error: BaseException) -> str:
    # The first line only: SQLAlchemy appends the statement and its parameters below it.
    message = str(error).partition("\n")[0]
    name = type(error).__name__
    return f"{name}: {message}"[:MAX_ERROR_LENGTH] if message else name


def _metadata(engine: OcrEngine, reading: OcrReading, uploaded_at: dt.datetime) -> OcrMetadata:
    confidences = [confidence for confidence in reading.word_confidences if confidence != -1]
    return OcrMetadata(
        engine=engine.name,
        engine_version=engine.version(),
        languages=engine.languages,
        mean_word_confidence=fmean(confidences) if confidences else None,
        extraction=extract(reading.text, uploaded_at.astimezone(dt.UTC).date()),
        extractor_version=EXTRACTOR_VERSION,
    )
