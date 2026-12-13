import pytest

from tesseract_finance.worker import libpq_dsn


@pytest.mark.parametrize(
    ("database_url", "dsn"),
    [
        (
            "postgresql+psycopg://tf:tf@localhost:5434/tesseract_finance",
            "postgresql://tf:tf@localhost:5434/tesseract_finance",
        ),
        # Percent-encoding must reach libpq as written: it rejects a literal space.
        (
            "postgresql+psycopg://tf:p%20w%40x@db:5432/tf?sslmode=require",
            "postgresql://tf:p%20w%40x@db:5432/tf?sslmode=require",
        ),
        ("postgresql://tf:tf@db/tf", "postgresql://tf:tf@db/tf"),
    ],
)
def test_libpq_dsn_drops_only_the_driver_suffix(database_url: str, dsn: str) -> None:
    assert libpq_dsn(database_url) == dsn
