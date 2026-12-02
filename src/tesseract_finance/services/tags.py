import uuid
from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance.models import Tag


class DuplicateTagNameError(Exception):
    pass


class TagService:
    def __init__(self, session: AsyncSession, user_id: uuid.UUID) -> None:
        self.session = session
        self.user_id = user_id

    async def create(self, name: str) -> Tag:
        tag = Tag(user_id=self.user_id, name=name)
        self.session.add(tag)
        await self._commit()
        return tag

    async def list(self) -> Sequence[Tag]:
        result = await self.session.scalars(
            select(Tag).where(Tag.user_id == self.user_id).order_by(Tag.name, Tag.id)
        )
        return result.all()

    async def get(self, tag_id: uuid.UUID) -> Tag | None:
        return await self.session.scalar(
            select(Tag).where(Tag.id == tag_id, Tag.user_id == self.user_id)
        )

    async def rename(self, tag_id: uuid.UUID, name: str) -> Tag | None:
        tag = await self.get(tag_id)
        if tag is None:
            return None
        tag.name = name
        await self._commit()
        return tag

    async def delete(self, tag_id: uuid.UUID) -> bool:
        tag = await self.get(tag_id)
        if tag is None:
            return False
        await self.session.delete(tag)
        await self.session.commit()
        return True

    async def _commit(self) -> None:
        try:
            await self.session.commit()
        except IntegrityError as exc:
            await self.session.rollback()
            raise DuplicateTagNameError from exc
