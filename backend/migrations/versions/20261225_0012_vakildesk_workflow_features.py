"""vakildesk_workflow_features

Revision ID: 20261225_0012
Revises: 20261225_0011
Create Date: 2026-12-25 17:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261225_0012"
down_revision: str | Sequence[str] | None = "20261225_0011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Version-specific immutable AI summaries
    op.add_column("document_versions", sa.Column("ai_summary", sa.Text(), nullable=True))
    op.add_column(
        "document_versions",
        sa.Column(
            "ai_summary_status",
            sa.String(length=24),
            nullable=False,
            server_default="none",
        ),
    )
    op.add_column(
        "document_versions",
        sa.Column("ai_summary_generated_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "document_versions",
        sa.Column("ai_summary_model", sa.String(length=120), nullable=True),
    )

    # Review vs Approval distinction + document version stamp linkage
    op.add_column(
        "approval_requests",
        sa.Column("document_version_id", sa.Uuid(), nullable=True),
    )
    op.add_column(
        "approval_requests",
        sa.Column(
            "review_type",
            sa.String(length=24),
            nullable=False,
            server_default="approval",
        ),
    )

    # External counterparty OTP authentication
    op.add_column(
        "signature_participants",
        sa.Column("otp_required", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.add_column(
        "signature_participants",
        sa.Column("otp_code_hash", sa.String(length=64), nullable=True),
    )
    op.add_column(
        "signature_participants",
        sa.Column("otp_expires_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "signature_participants",
        sa.Column("otp_verified_at", sa.DateTime(timezone=True), nullable=True),
    )

    # Dedicated non-destructive Stop action tracking
    op.add_column(
        "contracts",
        sa.Column("stopped_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "contracts",
        sa.Column("stopped_by_user_id", sa.Uuid(), nullable=True),
    )
    op.add_column(
        "contracts",
        sa.Column("stop_reason", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("contracts", "stop_reason")
    op.drop_column("contracts", "stopped_by_user_id")
    op.drop_column("contracts", "stopped_at")
    op.drop_column("signature_participants", "otp_verified_at")
    op.drop_column("signature_participants", "otp_expires_at")
    op.drop_column("signature_participants", "otp_code_hash")
    op.drop_column("signature_participants", "otp_required")
    op.drop_column("approval_requests", "review_type")
    op.drop_column("approval_requests", "document_version_id")
    op.drop_column("document_versions", "ai_summary_model")
    op.drop_column("document_versions", "ai_summary_generated_at")
    op.drop_column("document_versions", "ai_summary_status")
    op.drop_column("document_versions", "ai_summary")
