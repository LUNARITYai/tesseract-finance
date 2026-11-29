import uuid

from sqlalchemy import ForeignKey, Index, String, func
from sqlalchemy.orm import Mapped, mapped_column

from tesseract_finance.models.base import Base, Timestamps


class Category(Timestamps, Base):
    """``user_id`` is NULL for a Global category, which is how ``is_global`` is derived."""

    __tablename__ = "categories"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    name: Mapped[str] = mapped_column(String(100))

    @property
    def is_global(self) -> bool:
        return self.user_id is None


Index("uq_categories_user_id_lower_name", Category.user_id, func.lower(Category.name), unique=True)
Index(
    "uq_categories_global_lower_name",
    func.lower(Category.name),
    unique=True,
    postgresql_where=Category.user_id.is_(None),
)
