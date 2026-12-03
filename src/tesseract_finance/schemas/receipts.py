import datetime as dt
import uuid

from pydantic import BaseModel, ConfigDict, computed_field

from tesseract_finance.models import ReceiptStatus
from tesseract_finance.ocr.extractor import Extraction


class OcrMetadata(BaseModel):
    """What is kept about a reading, stored as ``model_dump(mode="json")``."""

    engine: str
    engine_version: str
    languages: str
    mean_word_confidence: float | None  # None when no words were found
    extraction: Extraction
    extractor_version: int


class ReceiptAccepted(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    status: ReceiptStatus


class ReceiptFilters(BaseModel):
    """Query filters for the Receipt list; every field is optional and they combine with AND."""

    status: ReceiptStatus | None = None
    confirmed: bool | None = None


class ReceiptRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    status: ReceiptStatus
    content_type: str
    raw_text: str | None
    ocr_metadata: OcrMetadata | None
    error: str | None
    expense_id: uuid.UUID | None
    created_at: dt.datetime
    updated_at: dt.datetime

    @computed_field
    @property
    def confirmed(self) -> bool:
        return self.expense_id is not None
