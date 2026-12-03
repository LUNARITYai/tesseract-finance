"""What is kept about a reading, stored as ``model_dump(mode="json")``."""

from pydantic import BaseModel

from tesseract_finance.ocr.extractor import Extraction


class OcrMetadata(BaseModel):
    engine: str
    engine_version: str
    languages: str
    mean_word_confidence: float | None  # None when no words were found
    extraction: Extraction
    extractor_version: int
