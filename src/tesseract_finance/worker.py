"""The procrastinate app, shared by the API (which defers jobs) and the worker (which runs
them). Its tables are built by Alembic, together with ours.
"""

import uuid

from procrastinate import App, JobContext, PsycopgConnector, RetryStrategy
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance.config import get_settings
from tesseract_finance.db import get_sessionmaker
from tesseract_finance.ocr import processing
from tesseract_finance.ocr.engine import TesseractEngine
from tesseract_finance.storage import create_storage


def libpq_dsn(database_url: str) -> str:
    """``DATABASE_URL`` without SQLAlchemy's driver suffix. A plain string replacement, because
    re-rendering the URL would decode a percent-encoded password into one libpq rejects.
    """
    return database_url.replace("postgresql+psycopg://", "postgresql://", 1)


# Creating the app opens no connection.
app = App(connector=PsycopgConnector(conninfo=libpq_dsn(get_settings().database_url)))


# 3 retries after the first run, about 5 s, 25 s and 125 s apart.
MAX_ATTEMPTS = 3
RETRY = RetryStrategy(max_attempts=MAX_ATTEMPTS, exponential_wait=5)


@app.task(name="process_receipt", pass_context=True, retry=RETRY)
async def process_receipt(context: JobContext, receipt_id: str) -> None:
    def final_attempt(error: BaseException) -> bool:
        strategy = context.task.retry_strategy
        return (
            strategy is None
            or strategy.get_retry_decision(exception=error, job=context.job) is None
        )

    async with get_sessionmaker()() as session:
        # Only retries of a stalled job get past the limit: they ignore the strategy, so a
        # Receipt that kills its worker every time would otherwise be read for ever.
        if context.job.attempts > MAX_ATTEMPTS:
            await processing.abandon(session, uuid.UUID(receipt_id))
            return
        await processing.read_receipt(
            session,
            create_storage(get_settings().storage_dir),
            TesseractEngine(),
            uuid.UUID(receipt_id),
            final_attempt,
        )


@app.periodic(cron="* * * * *")
@app.task(name="retry_stalled_jobs", queueing_lock="retry_stalled_jobs", pass_context=True)
async def retry_stalled_jobs(context: JobContext, timestamp: int) -> None:
    """procrastinate's recipe: jobs of a worker that stopped heartbeating are queued again."""
    for job in await context.app.job_manager.get_stalled_jobs():
        await context.app.job_manager.retry_job(job)


async def defer_process_receipt(session: AsyncSession, receipt_id: uuid.UUID) -> None:
    """Writes the job in the session's current transaction: it appears when that commits and not
    otherwise. The job goes through the session's own connection, so ``app`` needs no opening.
    Failures raise procrastinate's exceptions, not SQLAlchemy's.
    """
    connection = await session.connection()
    raw = await connection.get_raw_connection()
    job = process_receipt.configure(connection=raw.driver_connection)
    await job.defer_async(receipt_id=str(receipt_id))  # job arguments must be JSON
