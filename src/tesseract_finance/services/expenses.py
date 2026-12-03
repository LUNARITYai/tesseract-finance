import uuid
from collections.abc import Sequence

from sqlalchemy import ColumnElement, and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance.models import Category, Expense, Tag
from tesseract_finance.models.category import visible_to
from tesseract_finance.models.expense import expense_tags
from tesseract_finance.schemas.expenses import ExpenseCreate, ExpenseFilters, ExpenseUpdate
from tesseract_finance.schemas.pagination import PageParams


class UnknownCategoryError(Exception):
    """The Category does not exist or belongs to another user."""


class UnknownTagsError(Exception):
    """A tag id does not exist or belongs to another user."""


class ExpenseService:
    def __init__(self, session: AsyncSession, user_id: uuid.UUID) -> None:
        self.session = session
        self.user_id = user_id

    async def _ensure_category_visible(self, category_id: uuid.UUID | None) -> None:
        if category_id is None:
            return
        found = await self.session.scalar(
            select(Category.id).where(Category.id == category_id, visible_to(self.user_id))
        )
        if found is None:
            raise UnknownCategoryError

    async def create(self, data: ExpenseCreate) -> Expense:
        expense = await self.add(data)
        await self.session.commit()
        return expense

    async def add(self, data: ExpenseCreate) -> Expense:
        """``create`` without the commit, for a caller that writes more in the same transaction."""
        await self._ensure_category_visible(data.category_id)
        tags = await self._resolve_tags(data.tag_ids)
        expense = Expense(
            user_id=self.user_id,
            tags=tags,
            receipt=None,  # loaded, so that reading ``receipt_id`` needs no query
            **data.model_dump(exclude={"tag_ids"}),
        )
        self.session.add(expense)
        return expense

    async def _resolve_tags(self, tag_ids: Sequence[uuid.UUID]) -> list[Tag]:
        wanted = set(tag_ids)
        if not wanted:
            return []
        found = await self.session.scalars(
            select(Tag).where(Tag.id.in_(wanted), Tag.user_id == self.user_id)
        )
        tags = list(found)
        if len(tags) != len(wanted):
            raise UnknownTagsError
        return tags

    def _conditions(self, filters: ExpenseFilters) -> list[ColumnElement[bool]]:
        conditions: list[ColumnElement[bool]] = []
        if filters.start_date is not None:
            conditions.append(Expense.date >= filters.start_date)
        if filters.end_date is not None:
            conditions.append(Expense.date <= filters.end_date)
        if filters.is_planned is not None:
            conditions.append(Expense.is_planned == filters.is_planned)
        if filters.currency is not None:
            conditions.append(Expense.currency == filters.currency)
        if filters.category_id is not None:
            conditions.append(Expense.category_id == filters.category_id)
        if filters.tag_id is not None:
            conditions.append(
                Expense.id.in_(
                    select(expense_tags.c.expense_id)
                    .join(Tag, Tag.id == expense_tags.c.tag_id)
                    .where(expense_tags.c.tag_id == filters.tag_id, Tag.user_id == self.user_id)
                )
            )
        return conditions

    async def list(
        self, page: PageParams, filters: ExpenseFilters
    ) -> tuple[Sequence[Expense], int]:
        owned = and_(Expense.user_id == self.user_id, *self._conditions(filters))
        total = await self.session.scalar(select(func.count()).select_from(Expense).where(owned))
        items = await self.session.scalars(
            select(Expense)
            .where(owned)
            .order_by(Expense.date.desc(), Expense.created_at.desc(), Expense.id.desc())
            .limit(page.limit)
            .offset(page.offset)
            # Refresh rows already in the session so a re-read after a write is not stale.
            .execution_options(populate_existing=True)
        )
        return items.all(), total or 0

    async def get(self, expense_id: uuid.UUID) -> Expense | None:
        return await self.session.scalar(
            select(Expense)
            .where(Expense.id == expense_id, Expense.user_id == self.user_id)
            # Reload `tags` and columns for an Expense already in the session
            # (expire_on_commit=False), so PATCH/GET never return stale values.
            .execution_options(populate_existing=True)
        )

    async def update(self, expense_id: uuid.UUID, changes: ExpenseUpdate) -> Expense | None:
        expense = await self.get(expense_id)
        if expense is None:
            return None
        values = changes.model_dump(exclude_unset=True)
        await self._ensure_category_visible(values.get("category_id"))
        if "tag_ids" in values:
            expense.tags = await self._resolve_tags(values.pop("tag_ids"))
        for name, value in values.items():
            setattr(expense, name, value)
        await self.session.commit()
        return expense

    async def delete(self, expense_id: uuid.UUID) -> bool:
        expense = await self.get(expense_id)
        if expense is None:
            return False
        await self.session.delete(expense)
        await self.session.commit()
        return True
