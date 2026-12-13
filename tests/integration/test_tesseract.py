"""Real Tesseract on the synthetic Receipts that ``scripts/make_receipt_fixtures.py`` renders."""

from io import BytesIO
from pathlib import Path

import pytesseract
import pytest
from PIL import Image, ImageOps
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance.models import ReceiptStatus, User
from tesseract_finance.ocr.engine import TesseractEngine
from tesseract_finance.ocr.processing import read_receipt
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


@pytest.mark.parametrize(
    "name", ["english.png", "english_sideways.jpg", "english.webp", "english_sideways.webp"]
)
def test_engine_reads_an_english_receipt(name: str) -> None:
    reading = TesseractEngine().read(fixture(name))

    assert "CORNER SHOP" in reading.text
    assert "TOTAL USD" in reading.text
    words = [confidence for confidence in reading.word_confidences if confidence != -1]
    assert words
    assert all(0 <= confidence <= 100 for confidence in words)


def on_a_transparent_background(name: str, mode: str, image_format: str) -> bytes:
    """The fixture's letters in opaque black, on pixels that are black too but see-through, as
    some scanning apps and screenshot tools save an image.
    """
    ink = ImageOps.invert(Image.open(FIXTURES / name).convert("L"))
    image = Image.new("RGBA", ink.size, "black")
    image.putalpha(ink)
    buffer = BytesIO()
    # Without the last two a WebP is lossy and free to repaint what cannot be seen; a PNG
    # ignores them.
    image.convert(mode).save(buffer, image_format, lossless=True, exact=True)
    return buffer.getvalue()


# "LA" is grey with alpha, "PA" would not survive saving: "P" keeps its transparency in a table.
# A WebP with alpha is always "RGBA".
@pytest.mark.parametrize(
    ("image_format", "mode"), [("PNG", "RGBA"), ("PNG", "LA"), ("PNG", "P"), ("WEBP", "RGBA")]
)
def test_engine_reads_a_receipt_with_a_transparent_background(image_format: str, mode: str) -> None:
    image = on_a_transparent_background("english.png", mode, image_format)

    reading = TesseractEngine().read(image)

    assert "CORNER SHOP" in reading.text
    assert "TOTAL USD" in reading.text


def test_engine_reads_the_first_frame_of_an_animated_webp() -> None:
    receipt = Image.open(FIXTURES / "english.png").convert("RGB")
    blank = Image.new("RGB", receipt.size, "white")
    buffer = BytesIO()
    receipt.save(buffer, "WEBP", save_all=True, append_images=[blank], lossless=True)

    reading = TesseractEngine().read(buffer.getvalue())

    assert "TOTAL USD" in reading.text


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
        ("english.webp", {"amount": "7.70", "currency": "USD", "date": "2026-11-23"}),
        ("english_sideways.webp", {"amount": "7.70", "currency": "USD", "date": "2026-11-23"}),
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

    await read_receipt(session, storage, TesseractEngine(), receipt.id, lambda _: True)

    await session.refresh(receipt)
    assert receipt.status == ReceiptStatus.DONE
    assert receipt.ocr_metadata["extraction"] == extraction
    assert receipt.ocr_metadata["engine"] == "tesseract"
    assert receipt.ocr_metadata["languages"] == "pol+eng"
    assert receipt.ocr_metadata["mean_word_confidence"] > 60
