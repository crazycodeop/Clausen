"""Add pinned message and read receipt columns to contract_comments.

Revision ID: 20261231_0017
Revises: 20261230_0016
Create Date: 2026-12-31
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20261231_0017"
down_revision: str | None = "20261230_0016"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "contract_comments",
        sa.Column("pinned_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "contract_comments",
        sa.Column("pinned_by_user_id", sa.UUID(), nullable=True),
    )
    op.create_foreign_key(
        "fk_contract_comments_pinned_by_user_id",
        "contract_comments",
        "users",
        ["pinned_by_user_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.add_column(
        "contract_comments",
        sa.Column(
            "read_by",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
    )


def downgrade() -> None:
    op.drop_column("contract_comments", "read_by")
    op.drop_constraint(
        "fk_contract_comments_pinned_by_user_id",
        "contract_comments",
        type_="foreignkey",
    )
    op.drop_column("contract_comments", "pinned_by_user_id")
    op.drop_column("contract_comments", "pinned_at")
