"""create receipts"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

from tesseract_finance.models.base import create_updated_at_trigger, drop_updated_at_trigger

revision: str = "cf523feda272"
down_revision: str | None = "c17e0000ca70"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "receipts",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("file_path", sa.Text(), nullable=False),
        sa.Column("content_type", sa.String(length=50), nullable=False),
        sa.Column("status", sa.String(length=20), server_default="pending", nullable=False),
        sa.Column("raw_text", sa.Text(), nullable=True),
        sa.Column(
            "ocr_metadata",
            postgresql.JSONB(none_as_null=True, astext_type=sa.Text()),
            nullable=True,
        ),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("expense_id", sa.Uuid(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "status IN ('pending', 'processing', 'done', 'failed')", name=op.f("ck_receipts_status")
        ),
        sa.ForeignKeyConstraint(
            ["expense_id"],
            ["expenses.id"],
            name=op.f("fk_receipts_expense_id_expenses"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_receipts_user_id_users")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_receipts")),
        sa.UniqueConstraint("expense_id", name=op.f("uq_receipts_expense_id")),
    )
    op.create_index(
        "ix_receipts_user_id_created_at",
        "receipts",
        ["user_id", sa.literal_column("created_at DESC")],
        unique=False,
    )
    op.execute(create_updated_at_trigger("receipts"))


def downgrade() -> None:
    op.execute(drop_updated_at_trigger("receipts"))
    op.drop_index("ix_receipts_user_id_created_at", table_name="receipts")
    op.drop_table("receipts")
