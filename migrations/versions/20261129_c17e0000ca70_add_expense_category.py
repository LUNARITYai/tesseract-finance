"""add category to expenses"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c17e0000ca70"
down_revision: str | None = "a15c0de15a15"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("expenses", sa.Column("category_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        "expenses_category_id_fkey",
        "expenses",
        "categories",
        ["category_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint("expenses_category_id_fkey", "expenses", type_="foreignkey")
    op.drop_column("expenses", "category_id")
