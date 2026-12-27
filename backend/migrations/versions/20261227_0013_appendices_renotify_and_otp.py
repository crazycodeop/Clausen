"""appendices_post_sign_expiry_and_merged_pdf

Revision ID: 20261227_0013
Revises: 20261225_0012
Create Date: 2026-12-27 09:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261227_0013"
down_revision: str | Sequence[str] | None = "20261225_0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "contract_appendices",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("contract_id", sa.Uuid(), nullable=False),
        sa.Column("document_id", sa.Uuid(), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "include_in_merge",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
        sa.Column("created_by_user_id", sa.Uuid(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id", "contract_id"],
            ["contracts.organization_id", "contracts.id"],
            name="fk_ca_contract_org",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id", "document_id"],
            ["documents.organization_id", "documents.id"],
            name="fk_ca_document_org",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["created_by_user_id"],
            ["users.id"],
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "organization_id",
            "contract_id",
            "document_id",
            name="uq_contract_appendix_doc",
        ),
    )
    op.create_index(
        "idx_contract_appendices_org_contract",
        "contract_appendices",
        ["organization_id", "contract_id", "sort_order"],
    )

    op.add_column(
        "contracts",
        sa.Column(
            "authoritative_merged_pdf",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )
    op.add_column(
        "contracts",
        sa.Column("final_pdf_document_id", sa.Uuid(), nullable=True),
    )

    op.add_column(
        "signature_participants",
        sa.Column("post_sign_expires_at", sa.DateTime(timezone=True), nullable=True),
    )

    # Enforce tenant RLS on contract_appendices when running on PostgreSQL
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("ALTER TABLE contract_appendices ENABLE ROW LEVEL SECURITY;")
        op.execute("ALTER TABLE contract_appendices FORCE ROW LEVEL SECURITY;")
        op.execute(
            """
            CREATE POLICY tenant_isolation_contract_appendices
            ON contract_appendices
            USING (
                current_setting('app.current_organization_id', true) IS NOT NULL
                AND current_setting('app.current_organization_id', true) <> ''
                AND organization_id = current_setting('app.current_organization_id', true)::uuid
            )
            WITH CHECK (
                current_setting('app.current_organization_id', true) IS NOT NULL
                AND current_setting('app.current_organization_id', true) <> ''
                AND organization_id = current_setting('app.current_organization_id', true)::uuid
            );
            """
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute(
            "DROP POLICY IF EXISTS tenant_isolation_contract_appendices ON contract_appendices;"
        )
    op.drop_column("signature_participants", "post_sign_expires_at")
    op.drop_column("contracts", "final_pdf_document_id")
    op.drop_column("contracts", "authoritative_merged_pdf")
    op.drop_index("idx_contract_appendices_org_contract", table_name="contract_appendices")
    op.drop_table("contract_appendices")
