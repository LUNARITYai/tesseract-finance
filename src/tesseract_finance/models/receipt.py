import uuid
from enum import StrEnum
from typing import Any

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from tesseract_finance.models.base import Base, Timestamps


class ReceiptStatus(StrEnum):
    """How far the reading got. Being confirmed is not a status: see ``Receipt.expense_id``."""

    PENDING = "pending"
    PROCESSING = "processing"
    DONE = "done"
    FAILED = "failed"


# The reading is still to finish in these: ``done`` and ``failed`` are final.
UNFINISHED_STATUSES = (ReceiptStatus.PENDING, ReceiptStatus.PROCESSING)


_STATUSES = ", ".join(f"'{status}'" for status in ReceiptStatus)


class Receipt(Timestamps, Base):
    __tablename__ = "receipts"
    __table_args__ = (CheckConstraint(f"status IN ({_STATUSES})", name="status"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    file_path: Mapped[str] = mapped_column(Text)  # the Storage key
    content_type: Mapped[str] = mapped_column(String(50))
    status: Mapped[str] = mapped_column(String(20), server_default=ReceiptStatus.PENDING.value)
    raw_text: Mapped[str | None] = mapped_column(Text)
    ocr_metadata: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    error: Mapped[str | None] = mapped_column(Text)
    expense_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("expenses.id", ondelete="SET NULL"), unique=True
    )


Index("ix_receipts_user_id_created_at", Receipt.user_id, Receipt.created_at.desc())
