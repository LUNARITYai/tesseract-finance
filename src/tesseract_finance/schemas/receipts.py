import datetime as dt
import uuid

from pydantic import BaseModel, ConfigDict, computed_field, field_validator

from tesseract_finance.models import ReceiptStatus
from tesseract_finance.ocr.metadata import OcrMetadata
from tesseract_finance.schemas.expenses import Currency, ExpenseCreate
from tesseract_finance.schemas.money import Amount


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
