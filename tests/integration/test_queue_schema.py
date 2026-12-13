from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


async def test_bootstrap_creates_the_job_queue_tables(session: AsyncSession) -> None:
    assert await session.scalar(text("SELECT count(*) FROM procrastinate_jobs")) == 0
