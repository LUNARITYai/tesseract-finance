"""A stand-in OCR engine."""

from collections.abc import Callable

from tesseract_finance.ocr.engine import OcrReading


class FakeOcrEngine:
    name = "fake"
    languages = "pol+eng"

    def __init__(
        self,
        text: str = "",
        word_confidences: list[float] | None = None,
        while_reading: Callable[[], None] | None = None,
    ) -> None:
        self.reading = OcrReading(text, word_confidences or [])
        self.while_reading = while_reading
        self.images: list[bytes] = []

    def version(self) -> str:
        return "1.2.3"

    def read(self, image: bytes) -> OcrReading:
        self.images.append(image)
        if self.while_reading:
            self.while_reading()
        return self.reading
