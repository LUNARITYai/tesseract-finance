"""create expense_tags"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "e18e18e18e18"
down_revision: str | None = "a15c0de15a15"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "expense_tags",
        sa.Column("expense_id", sa.Uuid(), nullable=False),
        sa.Column("tag_id", sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(
            ["expense_id"],
            ["expenses.id"],
            name=op.f("fk_expense_tags_expense_id_expenses"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["tag_id"],
            ["tags.id"],
            name=op.f("fk_expense_tags_tag_id_tags"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("expense_id", "tag_id", name=op.f("pk_expense_tags")),
    )
    op.create_index(op.f("ix_expense_tags_tag_id"), "expense_tags", ["tag_id"])


def downgrade() -> None:
    op.drop_index(op.f("ix_expense_tags_tag_id"), table_name="expense_tags")
    op.drop_table("expense_tags")
