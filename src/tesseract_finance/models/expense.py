import datetime as dt
import uuid
from decimal import Decimal

from sqlalchemy import (
    CHAR,
    CheckConstraint,
    Column,
    ForeignKey,
    Index,
    Numeric,
    String,
    Table,
    Text,
    false,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from tesseract_finance.models.base import Base, Timestamps
from tesseract_finance.models.receipt import Receipt
from tesseract_finance.models.tag import Tag

expense_tags = Table(
    "expense_tags",
    Base.metadata,
    Column("expense_id", ForeignKey("expenses.id", ondelete="CASCADE"), primary_key=True),
    Column("tag_id", ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True, index=True),
)


class Expense(Timestamps, Base):
    __tablename__ = "expenses"
    __table_args__ = (
        CheckConstraint("amount > 0", name="amount_positive"),
        CheckConstraint("currency ~ '^[A-Z]{3}$'", name="currency_code"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    currency: Mapped[str] = mapped_column(CHAR(3), server_default="PLN")
    date: Mapped[dt.date]
    description: Mapped[str | None] = mapped_column(String(500))
    source_url: Mapped[str | None] = mapped_column(Text)
    is_planned: Mapped[bool] = mapped_column(server_default=false())
    category_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("categories.id", ondelete="SET NULL"), index=True
    )
    tags: Mapped[list[Tag]] = relationship(
        secondary=expense_tags, order_by=(Tag.name, Tag.id), lazy="selectin", passive_deletes=True
    )
    # Read-only: the link is written through ``Receipt.expense_id``.
    receipt: Mapped[Receipt | None] = relationship(viewonly=True, lazy="selectin")

    @property
    def receipt_id(self) -> uuid.UUID | None:
        return self.receipt.id if self.receipt else None


Index("ix_expenses_user_id_date", Expense.user_id, Expense.date.desc())
