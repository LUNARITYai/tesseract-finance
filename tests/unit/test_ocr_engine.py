"""What the real engine raises for a photo it cannot decode. This needs no Tesseract binary."""

from io import BytesIO

import pytest
from PIL import Image

from tesseract_finance.ocr.engine import TesseractEngine, UndecodableImageError


def truncated_png() -> bytes:
    buffer = BytesIO()
    Image.effect_noise((200, 200), 50).save(buffer, "PNG")
    return buffer.getvalue()[: len(buffer.getvalue()) // 2]


@pytest.mark.parametrize(
    "image", [b"", b"not an image", truncated_png()], ids=["empty", "text", "truncated"]
)
def test_an_undecodable_photo_is_told_apart_from_a_failing_tesseract(image: bytes) -> None:
    with pytest.raises(UndecodableImageError):
        TesseractEngine().read(image)
