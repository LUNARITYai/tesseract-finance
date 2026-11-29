"""add category to expenses"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c17e0000ca70"
down_revision: str | None = "e18e18e18e18"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("expenses", sa.Column("category_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        op.f("fk_expenses_category_id_categories"),
        "expenses",
        "categories",
        ["category_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index(op.f("ix_expenses_category_id"), "expenses", ["category_id"])


def downgrade() -> None:
    op.drop_index(op.f("ix_expenses_category_id"), table_name="expenses")
    op.drop_constraint("fk_expenses_category_id_categories", "expenses", type_="foreignkey")
    op.drop_column("expenses", "category_id")
