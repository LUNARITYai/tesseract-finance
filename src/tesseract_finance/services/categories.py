import uuid
from collections.abc import Sequence

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance.models import Category
from tesseract_finance.schemas.categories import CategoryCreate, CategoryUpdate


class CategoryNotFoundError(Exception):
    pass


class GlobalCategoryError(Exception):
    pass


class CategoryNameTakenError(Exception):
    pass


class CategoryService:
    def __init__(self, session: AsyncSession, user_id: uuid.UUID) -> None:
        self.session = session
        self.user_id = user_id

    def _visible(self):
        return or_(Category.user_id.is_(None), Category.user_id == self.user_id)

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

    async def create(self, data: CategoryCreate) -> Category:
        await self._ensure_name_free(data.name)
        category = Category(user_id=self.user_id, name=data.name)
        self.session.add(category)
        await self.session.commit()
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

    async def update(self, category_id: uuid.UUID, changes: CategoryUpdate) -> Category:
        category = await self._get_writable(category_id)
        await self._ensure_name_free(changes.name, exclude_id=category.id)
        category.name = changes.name
        await self.session.commit()
        return category

    async def delete(self, category_id: uuid.UUID) -> None:
        category = await self._get_writable(category_id)
        await self.session.delete(category)
        await self.session.commit()
