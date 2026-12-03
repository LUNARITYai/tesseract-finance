"""The procrastinate app, shared by the API (which defers jobs) and the worker (which runs
them). Its tables are built by Alembic, together with ours.
"""

import uuid

from procrastinate import App, JobContext, PsycopgConnector
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance.config import get_settings
from tesseract_finance.db import get_sessionmaker
from tesseract_finance.ocr import processing
from tesseract_finance.ocr.engine import TesseractEngine
from tesseract_finance.storage import LocalStorage


def libpq_dsn(database_url: str) -> str:
    """``DATABASE_URL`` without SQLAlchemy's driver suffix. A plain string replacement, because
    re-rendering the URL would decode a percent-encoded password into one libpq rejects.
    """
    return database_url.replace("postgresql+psycopg://", "postgresql://", 1)


# Creating the app opens no connection.
app = App(connector=PsycopgConnector(conninfo=libpq_dsn(get_settings().database_url)))


@app.task(name="process_receipt", pass_context=True)
async def process_receipt(context: JobContext, receipt_id: str) -> None:
    async with get_sessionmaker()() as session:
        await processing.process_receipt(
            session,
            LocalStorage(get_settings().storage_dir),
            TesseractEngine(),
            uuid.UUID(receipt_id),
            final_attempt=lambda _: True,  # the task has no retry strategy
        )


async def defer_process_receipt(session: AsyncSession, receipt_id: uuid.UUID) -> None:
    """Writes the job in the session's current transaction: it appears when that commits and not
    otherwise. The job goes through the session's own connection, so ``app`` needs no opening.
    Failures raise procrastinate's exceptions, not SQLAlchemy's.
    """
    connection = await session.connection()
    raw = await connection.get_raw_connection()
    job = process_receipt.configure(connection=raw.driver_connection)
    await job.defer_async(receipt_id=str(receipt_id))  # job arguments must be JSON
