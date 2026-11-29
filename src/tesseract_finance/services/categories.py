import uuid
from collections.abc import Sequence

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance.models import Category


class CategoryService:
    def __init__(self, session: AsyncSession, user_id: uuid.UUID) -> None:
        self.session = session
        self.user_id = user_id

    async def list(self) -> Sequence[Category]:
        visible = or_(Category.user_id.is_(None), Category.user_id == self.user_id)
        result = await self.session.scalars(
            select(Category).where(visible).order_by(Category.name, Category.id)
        )
        return result.all()
