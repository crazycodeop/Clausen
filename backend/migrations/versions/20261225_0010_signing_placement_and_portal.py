"""signing_placement_and_portal

Revision ID: 20261225_0010
Revises: 20261220_0009
Create Date: 2026-12-25 12:35:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20261225_0010"
down_revision: str | Sequence[str] | None = "20261220_0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "contracts",
        sa.Column(
            "signing_placement_mode",
            sa.String(length=16),
            nullable=False,
            server_default="footer",
        ),
    )
    op.add_column(
        "contracts",
        sa.Column(
            "signature_fields",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="[]",
        ),
    )

    op.add_column(
        "signature_requests",
        sa.Column(
            "signing_placement_mode",
            sa.String(length=16),
            nullable=False,
            server_default="footer",
        ),
    )
    op.add_column(
        "signature_requests",
        sa.Column(
            "signature_fields_snapshot",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="[]",
        ),
    )

    op.add_column(
        "signature_participants",
        sa.Column("access_token_hash", sa.String(length=64), nullable=True),
    )
    op.add_column(
        "signature_participants",
        sa.Column("access_expires_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "signature_participants",
        sa.Column("viewed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "signature_participants",
        sa.Column("signature_data", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )
    op.add_column(
        "signature_participants",
        sa.Column("decline_reason", sa.Text(), nullable=True),
    )
    op.create_index(
        "idx_sig_participants_token_hash",
        "signature_participants",
        ["access_token_hash"],
        unique=True,
    )


def downgrade() -> None:
    op.drop_index("idx_sig_participants_token_hash", table_name="signature_participants")
    op.drop_column("signature_participants", "decline_reason")
    op.drop_column("signature_participants", "signature_data")
    op.drop_column("signature_participants", "viewed_at")
    op.drop_column("signature_participants", "access_expires_at")
    op.drop_column("signature_participants", "access_token_hash")
    op.drop_column("signature_requests", "signature_fields_snapshot")
    op.drop_column("signature_requests", "signing_placement_mode")
    op.drop_column("contracts", "signature_fields")
    op.drop_column("contracts", "signing_placement_mode")
