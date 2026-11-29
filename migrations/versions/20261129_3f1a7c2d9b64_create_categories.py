"""create categories and seed Global categories"""

import uuid
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from tesseract_finance.models.base import create_updated_at_trigger

revision: str = "3f1a7c2d9b64"
down_revision: str | None = "8c32209ca5db"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Fixed ids, so a downgrade removes exactly these rows.
GLOBAL_CATEGORIES = {
    uuid.UUID("0b6f1a10-0000-4000-8000-000000000001"): "Groceries",
    uuid.UUID("0b6f1a10-0000-4000-8000-000000000002"): "Transport",
    uuid.UUID("0b6f1a10-0000-4000-8000-000000000003"): "Housing",
    uuid.UUID("0b6f1a10-0000-4000-8000-000000000004"): "Health",
    uuid.UUID("0b6f1a10-0000-4000-8000-000000000005"): "Entertainment",
    uuid.UUID("0b6f1a10-0000-4000-8000-000000000006"): "Music gear",
    uuid.UUID("0b6f1a10-0000-4000-8000-000000000007"): "Other",
}


def upgrade() -> None:
    categories = op.create_table(
        "categories",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=True),
        sa.Column("name", sa.String(length=100), nullable=False),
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
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_categories_user_id_users")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_categories")),
    )
    op.create_index(
        "uq_categories_user_id_lower_name",
        "categories",
        ["user_id", sa.literal_column("lower(name)")],
        unique=True,
    )
    op.create_index(
        "uq_categories_global_lower_name",
        "categories",
        [sa.literal_column("lower(name)")],
        unique=True,
        postgresql_where=sa.text("user_id IS NULL"),
    )
    op.execute(create_updated_at_trigger("categories"))
    op.bulk_insert(
        categories,
        [{"id": id_, "user_id": None, "name": name} for id_, name in GLOBAL_CATEGORIES.items()],
    )


def downgrade() -> None:
    op.drop_table("categories")
