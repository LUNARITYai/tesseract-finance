import uuid
from collections.abc import Sequence

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance.models import Category
from tesseract_finance.models.category import visible_to


class CategoryError(Exception):
    """Base of the errors the API maps to HTTP responses."""


class CategoryNotFoundError(CategoryError):
    pass


class GlobalCategoryError(CategoryError):
    pass


class CategoryNameTakenError(CategoryError):
    pass


class CategoryService:
    def __init__(self, session: AsyncSession, user_id: uuid.UUID) -> None:
        self.session = session
        self.user_id = user_id

    def _visible(self):
        return visible_to(self.user_id)

    async def list(self) -> Sequence[Category]:
        result = await self.session.scalars(
            select(Category).where(self._visible()).order_by(Category.name, Category.id)
        )
        return result.all()

    async def _ensure_name_free(self, name: str, exclude_id: uuid.UUID | None = None) -> None:
        """A name clashes with a Global category or another of the user's Categories."""
        query = select(Category.id).where(
            self._visible(), func.lower(Category.name) == name.lower()
        )
        if exclude_id is not None:
            query = query.where(Category.id != exclude_id)
        if await self.session.scalar(query.limit(1)) is not None:
            raise CategoryNameTakenError

    async def create(self, name: str) -> Category:
        await self._ensure_name_free(name)
        category = Category(user_id=self.user_id, name=name)
        self.session.add(category)
        await self._commit()
        return category

    async def _get_writable(self, category_id: uuid.UUID) -> Category:
        category = await self.session.scalar(
            select(Category).where(Category.id == category_id, self._visible())
        )
        if category is None:
            raise CategoryNotFoundError
        if category.is_global:
            raise GlobalCategoryError
        return category

    async def update(self, category_id: uuid.UUID, name: str) -> Category:
        category = await self._get_writable(category_id)
        await self._ensure_name_free(name, exclude_id=category.id)
        category.name = name
        await self._commit()
        return category

    async def delete(self, category_id: uuid.UUID) -> None:
        category = await self._get_writable(category_id)
        await self.session.delete(category)
        await self.session.commit()

    async def _commit(self) -> None:
        """The unique indexes decide a race that ``_ensure_name_free`` cannot."""
        try:
            await self.session.commit()
        except IntegrityError as exc:
            await self.session.rollback()
            raise CategoryNameTakenError from exc
