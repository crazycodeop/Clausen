"""clause_deviations_followers_and_lifecycle

Revision ID: 20261225_0011
Revises: 20261225_0010
Create Date: 2026-12-25 16:40:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261225_0011"
down_revision: str | Sequence[str] | None = "20261225_0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "contracts",
        sa.Column("termination_date", sa.Date(), nullable=True),
    )
    op.add_column(
        "contracts",
        sa.Column("termination_reason", sa.Text(), nullable=True),
    )
    op.add_column(
        "approval_requests",
        sa.Column(
            "approval_stage",
            sa.String(length=32),
            nullable=False,
            server_default="creation",
        ),
    )
    op.add_column(
        "approval_requests",
        sa.Column(
            "lock_editing",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )
    op.add_column(
        "document_versions",
        sa.Column(
            "draft_stage",
            sa.String(length=32),
            nullable=False,
            server_default="internal_draft",
        ),
    )

    op.create_table(
        "contract_followers",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("contract_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("added_by_user_id", sa.Uuid(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name=op.f("fk_contract_followers_organization_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id", "contract_id"],
            ["contracts.organization_id", "contracts.id"],
            name="fk_cf_contract_org",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_contract_followers_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["added_by_user_id"],
            ["users.id"],
            name=op.f("fk_contract_followers_added_by_user_id_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_contract_followers")),
        sa.UniqueConstraint(
            "organization_id", "contract_id", "user_id", name="uq_contract_follower"
        ),
    )
    op.create_index(
        "idx_contract_followers_org_contract",
        "contract_followers",
        ["organization_id", "contract_id"],
    )

    op.create_table(
        "clause_deviations",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("contract_id", sa.Uuid(), nullable=False),
        sa.Column("document_version_id", sa.Uuid(), nullable=True),
        sa.Column("clause_title", sa.String(length=200), nullable=False),
        sa.Column("clause_reference", sa.String(length=100), nullable=True),
        sa.Column("standard_text", sa.Text(), nullable=True),
        sa.Column("proposed_text", sa.Text(), nullable=False),
        sa.Column("impact_summary", sa.Text(), nullable=True),
        sa.Column("severity", sa.String(length=32), nullable=False, server_default="medium"),
        sa.Column(
            "status", sa.String(length=32), nullable=False, server_default="pending_approval"
        ),
        sa.Column("assigned_approver_user_id", sa.Uuid(), nullable=True),
        sa.Column("decision_remarks", sa.Text(), nullable=True),
        sa.Column("decided_by_user_id", sa.Uuid(), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by_user_id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name=op.f("fk_clause_deviations_organization_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id", "contract_id"],
            ["contracts.organization_id", "contracts.id"],
            name="fk_cdev_contract_org",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["assigned_approver_user_id"],
            ["users.id"],
            name=op.f("fk_clause_deviations_assigned_approver_user_id_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["decided_by_user_id"],
            ["users.id"],
            name=op.f("fk_clause_deviations_decided_by_user_id_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["created_by_user_id"],
            ["users.id"],
            name=op.f("fk_clause_deviations_created_by_user_id_users"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_clause_deviations")),
    )
    op.create_index(
        "idx_clause_deviations_org_contract",
        "clause_deviations",
        ["organization_id", "contract_id"],
    )

    for tbl in ("contract_followers", "clause_deviations"):
        op.execute(f"ALTER TABLE {tbl} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {tbl} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"""
            CREATE POLICY tenant_isolation_{tbl} ON {tbl}
            USING (
                organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
            )
            WITH CHECK (
                organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
            )
            """
        )


def downgrade() -> None:
    for tbl in ("clause_deviations", "contract_followers"):
        op.execute(f"DROP POLICY IF EXISTS tenant_isolation_{tbl} ON {tbl}")
    op.drop_index("idx_clause_deviations_org_contract", table_name="clause_deviations")
    op.drop_table("clause_deviations")
    op.drop_index("idx_contract_followers_org_contract", table_name="contract_followers")
    op.drop_table("contract_followers")
    op.drop_column("document_versions", "draft_stage")
    op.drop_column("approval_requests", "lock_editing")
    op.drop_column("approval_requests", "approval_stage")
    op.drop_column("contracts", "termination_reason")
    op.drop_column("contracts", "termination_date")
