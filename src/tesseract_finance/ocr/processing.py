"""Reading one Receipt: the worker's job, free of the job queue."""

import asyncio
import datetime as dt
import uuid
from collections.abc import Callable
from statistics import fmean

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance.models import Receipt, ReceiptStatus
from tesseract_finance.ocr.engine import OcrEngine, OcrResult
from tesseract_finance.ocr.extractor import EXTRACTOR_VERSION, extract
from tesseract_finance.schemas.receipts import OcrMetadata
from tesseract_finance.storage import Storage

# Given what the reading failed with, says whether it will not be tried again.
FinalAttempt = Callable[[BaseException], bool]


async def process_receipt(
    session: AsyncSession,
    storage: Storage,
    engine: OcrEngine,
    receipt_id: uuid.UUID,
    final_attempt: FinalAttempt,
) -> None:
    """Moves the Receipt from ``processing`` to ``done``, committing each step. A Receipt deleted
    before or during the reading is not an error.
    """
    claimed = await session.execute(
        update(Receipt)
        .where(Receipt.id == receipt_id)
        .values(status=ReceiptStatus.PROCESSING)
        .returning(Receipt.file_path, Receipt.created_at)
    )
    receipt = claimed.one_or_none()
    if receipt is None:
        return
    await session.commit()  # visible to polling, and no transaction stays open while reading

    try:
        image = await storage.open(receipt.file_path)
    except FileNotFoundError:
        query = select(Receipt.id).where(Receipt.id == receipt_id)
        if await session.scalar(query) is None:
            return  # the photo went with the Receipt
        raise
    result = await asyncio.to_thread(engine.read, image)
    metadata = await asyncio.to_thread(_metadata, engine, result, receipt.created_at)

    await session.execute(
        update(Receipt)
        .where(Receipt.id == receipt_id)
        .values(
            status=ReceiptStatus.DONE,
            raw_text=result.text,
            ocr_metadata=metadata.model_dump(mode="json"),
            error=None,
        )
    )
    await session.commit()


def _metadata(engine: OcrEngine, result: OcrResult, uploaded_at: dt.datetime) -> OcrMetadata:
    confidences = [confidence for confidence in result.word_confidences if confidence != -1]
    return OcrMetadata(
        engine=engine.name,
        engine_version=engine.version(),
        languages=engine.languages,
        mean_word_confidence=fmean(confidences) if confidences else None,
        extraction=extract(result.text, uploaded_at.astimezone(dt.UTC).date()),
        extractor_version=EXTRACTOR_VERSION,
    )
