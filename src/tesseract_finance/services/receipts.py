import asyncio
import logging
import uuid
from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy import ColumnElement, and_, delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance.models import UNFINISHED_STATUSES, Expense, Receipt, ReceiptStatus
from tesseract_finance.ocr.extractor import Extraction
from tesseract_finance.ocr.metadata import OcrMetadata
from tesseract_finance.schemas.expenses import ExpenseCreate
from tesseract_finance.schemas.pagination import PageParams
from tesseract_finance.schemas.receipts import ReceiptConfirm, ReceiptFilters
from tesseract_finance.services.expenses import ExpenseService
from tesseract_finance.services.images import detect_format
from tesseract_finance.storage import Storage
from tesseract_finance.worker import defer_process_receipt

logger = logging.getLogger(__name__)


class ReceiptNotReadError(Exception):
    """The Receipt is still waiting to be read, or being read."""


class ReceiptAlreadyConfirmedError(Exception):
    """The Receipt already backs an Expense."""


class MissingFieldsError(Exception):
    """Neither the Confirm body nor the Extraction gives these Expense fields."""

    def __init__(self, names: list[str]) -> None:
        super().__init__(names)
        self.names = names


@dataclass(frozen=True)
class StoredImage:
    """A Receipt's photo, as it was uploaded."""

    data: bytes
    content_type: str


def expense_from(body: ReceiptConfirm, extraction: Extraction | None) -> ExpenseCreate:
    """The Expense a Confirm creates: what the body says, else what the Extraction says."""
    values = body.model_dump(exclude_none=True)
    if extraction is not None:
        values = extraction.model_dump(exclude_none=True) | values
    missing = [name for name in ("amount", "date") if name not in values]
    if missing:
        raise MissingFieldsError(missing)
    return ExpenseCreate.model_validate(values)


class ReceiptService:
    def __init__(self, session: AsyncSession, user_id: uuid.UUID, storage: Storage) -> None:
        self.session = session
        self.user_id = user_id
        self.storage = storage

    async def upload(self, data: bytes) -> Receipt:
        image = await asyncio.to_thread(detect_format, data)  # may decode the pixels
        receipt_id = uuid.uuid4()
        receipt = Receipt(
            id=receipt_id,
            user_id=self.user_id,
            file_path=f"{self.user_id}/{receipt_id}.{image.extension}",
            content_type=image.content_type,
            status=ReceiptStatus.PENDING,
        )
        key = receipt.file_path  # read before a rollback can expire the Receipt
        try:
            await self.storage.save(key, data)
            self.session.add(receipt)
            await self.session.flush()  # deferring does not autoflush
            await defer_process_receipt(self.session, receipt_id)
            await self.session.commit()
        except Exception:  # procrastinate's errors are not SQLAlchemy's
            await self._discard_file(key)
            await self.session.rollback()
            raise
        return receipt

    async def get(self, receipt_id: uuid.UUID) -> Receipt | None:
        return await self.session.scalar(
            select(Receipt).where(Receipt.id == receipt_id, Receipt.user_id == self.user_id)
        )

    async def image(self, receipt_id: uuid.UUID) -> StoredImage | None:
        """The stored photo, or ``None`` if there is no such Receipt or its file is missing."""
        receipt = await self.get(receipt_id)
        if receipt is None:
            return None
        try:
            data = await self.storage.open(receipt.file_path)
        except FileNotFoundError:
            logger.warning("The stored file %s is missing", receipt.file_path)
            return None
        return StoredImage(data, receipt.content_type)

    def _conditions(self, filters: ReceiptFilters) -> list[ColumnElement[bool]]:
        conditions: list[ColumnElement[bool]] = []
        if filters.status is not None:
            conditions.append(Receipt.status == filters.status)
        if filters.confirmed is not None:
            linked = Receipt.expense_id.is_not(None)
            conditions.append(linked if filters.confirmed else ~linked)
        return conditions

    async def list(
        self, page: PageParams, filters: ReceiptFilters
    ) -> tuple[Sequence[Receipt], int]:
        owned = and_(Receipt.user_id == self.user_id, *self._conditions(filters))
        total = await self.session.scalar(select(func.count()).select_from(Receipt).where(owned))
        items = await self.session.scalars(
            select(Receipt)
            .where(owned)
            .order_by(Receipt.created_at.desc(), Receipt.id.desc())
            .limit(page.limit)
            .offset(page.offset)
            # Refresh rows already in the session so a re-read after a write is not stale.
            .execution_options(populate_existing=True)
        )
        return items.all(), total or 0

    async def delete(self, receipt_id: uuid.UUID) -> bool:
        key = await self.session.scalar(
            delete(Receipt)
            .where(Receipt.id == receipt_id, Receipt.user_id == self.user_id)
            .returning(Receipt.file_path)
        )
        if key is None:
            return False
        # The file goes only once the row is gone for good: never a Receipt without its photo.
        await self.session.commit()
        await self._discard_file(key)
        return True

    async def confirm(self, receipt_id: uuid.UUID, body: ReceiptConfirm) -> Expense | None:
        """Create the Expense and link the Receipt to it in one transaction."""
        # Locked until the commit, so that simultaneous Confirms cannot both pass the checks.
        receipt = await self.session.scalar(
            select(Receipt)
            .where(Receipt.id == receipt_id, Receipt.user_id == self.user_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if receipt is None:
            return None
        if receipt.status in UNFINISHED_STATUSES:
            raise ReceiptNotReadError
        if receipt.expense_id is not None:
            raise ReceiptAlreadyConfirmedError
        metadata = receipt.ocr_metadata
        extraction = OcrMetadata.model_validate(metadata).extraction if metadata else None
        expenses = ExpenseService(self.session, self.user_id)
        expense = await expenses.add(expense_from(body, extraction))
        await self.session.flush()  # assigns the id the Receipt links to
        receipt.expense_id = expense.id
        await self.session.commit()
        # Reload: the Expense was built before it had a Receipt.
        return await expenses.get(expense.id)

    async def _discard_file(self, key: str) -> None:
        """Best effort: a leftover file is only logged, and never fails the request or hides
        the error being handled.
        """
        try:
            await self.storage.delete(key)
        except Exception:
            logger.exception("Could not delete the stored file %s", key)
