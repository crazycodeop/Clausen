"""approval_request_instructions

Revision ID: 20261227_0015
Revises: 20261227_0014
Create Date: 2026-12-27 17:22:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261227_0015"
down_revision: str | Sequence[str] | None = "20261227_0014"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "approval_requests",
        sa.Column("instructions", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("approval_requests", "instructions")
