import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance.models import Expense, Receipt, User


def receipt(user: User, **fields: object) -> Receipt:
    key = f"{user.id}/{uuid.uuid4()}.png"
    return Receipt(user_id=user.id, file_path=key, content_type="image/png", **fields)


async def test_confirmed_is_not_a_status(session: AsyncSession, user_a: User) -> None:
    session.add(receipt(user_a, status="confirmed"))

    with pytest.raises(IntegrityError, match="ck_receipts_status"):
        await session.flush()


async def test_an_expense_is_backed_by_at_most_one_receipt(
    session: AsyncSession, user_a: User
) -> None:
    expense = Expense(user_id=user_a.id, amount=1, date=text("current_date"))
    session.add(expense)
    await session.flush()
    session.add_all([receipt(user_a, expense_id=expense.id) for _ in range(2)])

    with pytest.raises(IntegrityError, match="uq_receipts_expense_id"):
        await session.flush()
