"""The procrastinate app, shared by the API (which defers jobs) and the worker (which runs
them). Its tables are built by Alembic, together with ours.
"""

from procrastinate import App, PsycopgConnector

from tesseract_finance.config import get_settings


def libpq_dsn(database_url: str) -> str:
    """``DATABASE_URL`` without SQLAlchemy's driver suffix. A plain string replacement, because
    re-rendering the URL would decode a percent-encoded password into one libpq rejects.
    """
    return database_url.replace("postgresql+psycopg://", "postgresql://", 1)


# Creating the app opens no connection.
app = App(connector=PsycopgConnector(conninfo=libpq_dsn(get_settings().database_url)))
