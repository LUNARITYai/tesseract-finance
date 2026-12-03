"""Real Tesseract on the synthetic Receipts that ``scripts/make_receipt_fixtures.py`` renders."""

from pathlib import Path

import pytesseract
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance.models import ReceiptStatus, User
from tesseract_finance.ocr.engine import TesseractEngine
from tesseract_finance.ocr.processing import process_receipt
from tesseract_finance.storage import LocalStorage
from tests.conftest import unavailable
from tests.receipts import add_receipt

pytestmark = pytest.mark.ocr

FIXTURES = Path(__file__).resolve().parent.parent / "fixtures" / "receipts"


def fixture(name: str) -> bytes:
    return (FIXTURES / name).read_bytes()


def require_polish() -> None:
    # Without its data Tesseract only warns and reads in English.
    if "pol" not in pytesseract.get_languages():
        unavailable("Tesseract has no Polish language data")


@pytest.mark.parametrize("name", ["english.png", "english_sideways.jpg"])
def test_engine_reads_an_english_receipt(name: str) -> None:
    result = TesseractEngine().read(fixture(name))

    assert "CORNER SHOP" in result.text
    assert "TOTAL USD" in result.text
    words = [confidence for confidence in result.word_confidences if confidence != -1]
    assert words
    assert all(0 <= confidence <= 100 for confidence in words)


def test_engine_reads_polish_letters() -> None:
    require_polish()

    text = TesseractEngine().read(fixture("polish.png")).text

    assert "DO ZAPŁATY" in text
    assert "SPOŻYWCZY" in text


def test_engine_reports_the_installed_version() -> None:
    assert TesseractEngine().version() == str(pytesseract.get_tesseract_version())


@pytest.mark.parametrize(
    ("name", "extraction"),
    [
        ("english.png", {"amount": "7.70", "currency": "USD", "date": "2026-11-23"}),
        ("english_sideways.jpg", {"amount": "7.70", "currency": "USD", "date": "2026-11-23"}),
        ("polish.png", {"amount": "12.99", "currency": "PLN", "date": "2026-11-23"}),
    ],
)
async def test_a_receipt_is_read_into_its_extraction(
    session: AsyncSession,
    storage: LocalStorage,
    user_a: User,
    name: str,
    extraction: dict[str, str],
) -> None:
    if name == "polish.png":
        require_polish()
    receipt = await add_receipt(session, storage, user_a, image=fixture(name))

    await process_receipt(session, storage, TesseractEngine(), receipt.id, lambda _: True)

    await session.refresh(receipt)
    assert receipt.status == ReceiptStatus.DONE
    assert receipt.ocr_metadata["extraction"] == extraction
    assert receipt.ocr_metadata["engine"] == "tesseract"
    assert receipt.ocr_metadata["languages"] == "pol+eng"
    assert receipt.ocr_metadata["mean_word_confidence"] > 60
