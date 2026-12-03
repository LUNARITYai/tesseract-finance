import datetime as dt
import uuid

from pydantic import BaseModel, ConfigDict, computed_field, field_validator

from tesseract_finance.models import ReceiptStatus
from tesseract_finance.ocr.extractor import Extraction
from tesseract_finance.schemas.expenses import Currency, ExpenseCreate
from tesseract_finance.schemas.money import Amount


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


class MissingFieldsError(Exception):
    """Neither the Confirm body nor the Extraction gives these Expense fields."""

    def __init__(self, names: list[str]) -> None:
        super().__init__(names)
        self.names = names


class ReceiptConfirm(ExpenseCreate):
    """The Expense create payload with every field optional. What is not sent for ``amount``,
    ``date`` and ``currency`` comes from the Extraction.
    """

    amount: Amount | None = None
    date: dt.date | None = None
    currency: Currency | None = None

    @field_validator("is_planned")
    @classmethod
    def reject_planned(cls, is_planned: bool) -> bool:
        if is_planned:
            raise ValueError("a Receipt cannot be confirmed into a Planned expense")
        return is_planned

    def to_expense(self, extraction: Extraction | None) -> ExpenseCreate:
        values = self.model_dump(exclude_none=True)
        if extraction is not None:
            values = extraction.model_dump(exclude_none=True) | values
        missing = [name for name in ("amount", "date") if name not in values]
        if missing:
            raise MissingFieldsError(missing)
        return ExpenseCreate.model_validate(values)
