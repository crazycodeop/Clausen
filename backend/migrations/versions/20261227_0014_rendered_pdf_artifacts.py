"""rendered_pdf_artifacts

Revision ID: 20261227_0014
Revises: 20261227_0013
Create Date: 2026-12-27 16:45:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261227_0014"
down_revision: str | Sequence[str] | None = "20261227_0013"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "document_versions",
        sa.Column("rendered_pdf_bucket", sa.String(length=120), nullable=True),
    )
    op.add_column(
        "document_versions",
        sa.Column("rendered_pdf_key", sa.String(length=512), nullable=True),
    )
    op.add_column(
        "document_versions",
        sa.Column(
            "rendered_pdf_status",
            sa.String(length=24),
            nullable=False,
            server_default="none",
        ),
    )
    op.add_column(
        "document_versions",
        sa.Column("rendered_pdf_error", sa.Text(), nullable=True),
    )
    op.add_column(
        "document_versions",
        sa.Column("rendered_pdf_page_count", sa.Integer(), nullable=True),
    )
    op.add_column(
        "document_versions",
        sa.Column("rendered_pdf_generated_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("document_versions", "rendered_pdf_generated_at")
    op.drop_column("document_versions", "rendered_pdf_page_count")
    op.drop_column("document_versions", "rendered_pdf_error")
    op.drop_column("document_versions", "rendered_pdf_status")
    op.drop_column("document_versions", "rendered_pdf_key")
    op.drop_column("document_versions", "rendered_pdf_bucket")
