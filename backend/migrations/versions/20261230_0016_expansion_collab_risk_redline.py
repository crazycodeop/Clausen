"""Add discussion visibility, risk assessments, and redline review tables.

Revision ID: 20261230_0016
Revises: 20261227_0015
Create Date: 2026-12-30
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20261230_0016"
down_revision: str | None = "20261227_0015"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # 1. Extend contract_comments for Internal / External / Document Comments
    op.add_column(
        "contract_comments",
        sa.Column(
            "visibility",
            sa.String(length=32),
            nullable=False,
            server_default="internal",
        ),
    )
    op.add_column(
        "contract_comments",
        sa.Column("document_id", sa.UUID(), nullable=True),
    )
    op.add_column(
        "contract_comments",
        sa.Column("document_version_id", sa.UUID(), nullable=True),
    )
    op.add_column(
        "contract_comments",
        sa.Column("page_number", sa.Integer(), nullable=True),
    )
    op.add_column(
        "contract_comments",
        sa.Column("anchor_text", sa.Text(), nullable=True),
    )
    op.add_column(
        "contract_comments",
        sa.Column(
            "reactions",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
    )
    op.add_column(
        "contract_comments",
        sa.Column(
            "attachments",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
    )
    op.add_column(
        "contract_comments",
        sa.Column("edited_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "contract_comments",
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.execute(
        "UPDATE contract_comments SET visibility = "
        "CASE WHEN is_internal THEN 'internal' ELSE 'external' END"
    )
    op.create_index(
        "ix_contract_comments_contract_vis",
        "contract_comments",
        ["organization_id", "contract_id", "visibility"],
    )

    # 2. Risk Assessments & Findings (Phase 5)
    op.create_table(
        "contract_risk_assessments",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column(
            "organization_id",
            sa.UUID(),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("contract_id", sa.UUID(), nullable=False),
        sa.Column("document_version_id", sa.UUID(), nullable=True),
        sa.Column("overall_risk_level", sa.String(length=32), nullable=False, server_default="low"),
        sa.Column("summary", sa.Text(), nullable=True),
        sa.Column("model_used", sa.String(length=120), nullable=True),
        sa.Column(
            "created_by_user_id",
            sa.UUID(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.UniqueConstraint("organization_id", "id", name="uq_risk_assessments_org_id"),
        sa.ForeignKeyConstraint(
            ["organization_id", "contract_id"],
            ["contracts.organization_id", "contracts.id"],
            name="fk_cra_contract_org",
            ondelete="CASCADE",
        ),
    )
    op.create_index(
        "ix_risk_assessments_contract",
        "contract_risk_assessments",
        ["organization_id", "contract_id", "created_at"],
    )

    op.create_table(
        "contract_risk_findings",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column(
            "organization_id",
            sa.UUID(),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("assessment_id", sa.UUID(), nullable=False),
        sa.Column("contract_id", sa.UUID(), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("category", sa.String(length=64), nullable=False),
        sa.Column("severity", sa.String(length=32), nullable=False, server_default="medium"),
        sa.Column("explanation", sa.Text(), nullable=False),
        sa.Column("relevant_clause", sa.Text(), nullable=True),
        sa.Column("source_document_name", sa.String(length=255), nullable=True),
        sa.Column("source_version_number", sa.Integer(), nullable=True),
        sa.Column("potential_impact", sa.Text(), nullable=True),
        sa.Column("suggested_action", sa.Text(), nullable=True),
        sa.Column("confidence", sa.String(length=32), nullable=True),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="open"),
        sa.Column("dismiss_reason", sa.Text(), nullable=True),
        sa.Column(
            "assigned_to_user_id",
            sa.UUID(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "reviewed_by_user_id",
            sa.UUID(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["organization_id", "assessment_id"],
            ["contract_risk_assessments.organization_id", "contract_risk_assessments.id"],
            name="fk_crf_assessment_org",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id", "contract_id"],
            ["contracts.organization_id", "contracts.id"],
            name="fk_crf_contract_org",
            ondelete="CASCADE",
        ),
    )
    op.create_index(
        "ix_risk_findings_contract",
        "contract_risk_findings",
        ["organization_id", "contract_id", "status"],
    )

    # 3. Redline Reviews & Proposed Changes (Phase 7)
    op.create_table(
        "redline_reviews",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column(
            "organization_id",
            sa.UUID(),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("contract_id", sa.UUID(), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("baseline_document_id", sa.UUID(), nullable=True),
        sa.Column("baseline_version_number", sa.Integer(), nullable=True),
        sa.Column("revised_filename", sa.String(length=255), nullable=False),
        sa.Column("revised_document_id", sa.UUID(), nullable=True),
        sa.Column("summary", sa.Text(), nullable=True),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="in_review"),
        sa.Column("additions_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("deletions_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("modifications_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "created_by_user_id",
            sa.UUID(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.UniqueConstraint("organization_id", "id", name="uq_redline_reviews_org_id"),
        sa.ForeignKeyConstraint(
            ["organization_id", "contract_id"],
            ["contracts.organization_id", "contracts.id"],
            name="fk_rr_contract_org",
            ondelete="CASCADE",
        ),
    )
    op.create_index(
        "ix_redline_reviews_contract",
        "redline_reviews",
        ["organization_id", "contract_id", "created_at"],
    )

    op.create_table(
        "redline_changes",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column(
            "organization_id",
            sa.UUID(),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("review_id", sa.UUID(), nullable=False),
        sa.Column("change_type", sa.String(length=32), nullable=False),
        sa.Column("category", sa.String(length=64), nullable=False, server_default="general"),
        sa.Column("significance", sa.String(length=32), nullable=False, server_default="medium"),
        sa.Column("location_label", sa.String(length=160), nullable=True),
        sa.Column("original_text", sa.Text(), nullable=True),
        sa.Column("proposed_text", sa.Text(), nullable=True),
        sa.Column("ai_explanation", sa.Text(), nullable=True),
        sa.Column("decision", sa.String(length=32), nullable=False, server_default="pending"),
        sa.Column("reviewer_comment", sa.Text(), nullable=True),
        sa.Column(
            "decided_by_user_id",
            sa.UUID(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["organization_id", "review_id"],
            ["redline_reviews.organization_id", "redline_reviews.id"],
            name="fk_rc_review_org",
            ondelete="CASCADE",
        ),
    )
    op.create_index(
        "ix_redline_changes_review",
        "redline_changes",
        ["organization_id", "review_id"],
    )

    # Enable RLS on new tenant-scoped tables matching existing convention
    for tbl in (
        "contract_risk_assessments",
        "contract_risk_findings",
        "redline_reviews",
        "redline_changes",
    ):
        op.execute(f"ALTER TABLE {tbl} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {tbl} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"""
            CREATE POLICY {tbl}_tenant_isolation ON {tbl}
            USING (
                current_setting('app.is_superadmin', true) = 'true'
                OR organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid
            )
            WITH CHECK (
                current_setting('app.is_superadmin', true) = 'true'
                OR organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid
            )
            """
        )


def downgrade() -> None:
    for tbl in (
        "redline_changes",
        "redline_reviews",
        "contract_risk_findings",
        "contract_risk_assessments",
    ):
        op.drop_table(tbl)
    op.drop_index("ix_contract_comments_contract_vis", table_name="contract_comments")
    for col in (
        "deleted_at",
        "edited_at",
        "attachments",
        "reactions",
        "anchor_text",
        "page_number",
        "document_version_id",
        "document_id",
        "visibility",
    ):
        op.drop_column("contract_comments", col)
