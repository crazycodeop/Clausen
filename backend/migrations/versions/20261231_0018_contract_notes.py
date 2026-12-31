"""Add contract_notes table for private per-user contract notes.

Revision ID: 20261231_0018
Revises: 20261231_0017
Create Date: 2026-12-31
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261231_0018"
down_revision: str | None = "20261231_0017"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "contract_notes",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("organization_id", sa.UUID(), nullable=False),
        sa.Column("contract_id", sa.UUID(), nullable=False),
        sa.Column("author_user_id", sa.UUID(), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=True),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["organization_id"], ["organizations.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["organization_id", "contract_id"],
            ["contracts.organization_id", "contracts.id"],
            name="fk_cnote_contract_org",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["author_user_id"], ["users.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("organization_id", "id", name="uq_contract_notes_org_id"),
    )
    op.create_index(
        "ix_contract_notes_org_contract_author",
        "contract_notes",
        ["organization_id", "contract_id", "author_user_id"],
    )
    op.execute("ALTER TABLE contract_notes ENABLE ROW LEVEL SECURITY")
    op.execute(
        """
        CREATE POLICY contract_notes_org_isolation ON contract_notes
        USING (
            organization_id::text = current_setting('app.current_organization_id', true)
            OR current_setting('app.current_organization_id', true) IS NULL
            OR current_setting('app.current_organization_id', true) = ''
        )
        """
    )


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS contract_notes_org_isolation ON contract_notes")
    op.drop_index("ix_contract_notes_org_contract_author", table_name="contract_notes")
    op.drop_table("contract_notes")
