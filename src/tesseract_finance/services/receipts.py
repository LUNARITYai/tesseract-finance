import logging
import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance.models import Expense, Receipt, ReceiptStatus
from tesseract_finance.schemas.receipts import OcrMetadata, ReceiptConfirm
from tesseract_finance.services.expenses import ExpenseService
from tesseract_finance.services.images import detect_format
from tesseract_finance.storage import Storage
from tesseract_finance.worker import defer_process_receipt

logger = logging.getLogger(__name__)


class ReceiptNotReadError(Exception):
    """The Receipt is still waiting to be read, or being read."""


class ReceiptAlreadyConfirmedError(Exception):
    """The Receipt already backs an Expense."""


class ReceiptService:
    def __init__(self, session: AsyncSession, user_id: uuid.UUID, storage: Storage) -> None:
        self.session = session
        self.user_id = user_id
        self.storage = storage

    async def upload(self, data: bytes) -> Receipt:
        image = detect_format(data)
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
        if receipt.status not in (ReceiptStatus.DONE, ReceiptStatus.FAILED):
            raise ReceiptNotReadError
        if receipt.expense_id is not None:
            raise ReceiptAlreadyConfirmedError
        metadata = receipt.ocr_metadata
        extraction = OcrMetadata.model_validate(metadata).extraction if metadata else None
        expenses = ExpenseService(self.session, self.user_id)
        expense = await expenses.add(body.to_expense(extraction))
        await self.session.flush()  # assigns the id the Receipt links to
        receipt.expense_id = expense.id
        await self.session.commit()
        # Reload: the Expense was built before it had a Receipt.
        return await expenses.get(expense.id)

    async def _discard_file(self, key: str) -> None:
        """Best effort: a failure here must not hide the error being handled."""
        try:
            await self.storage.delete(key)
        except Exception:
            logger.exception("Could not delete the stored file %s", key)
