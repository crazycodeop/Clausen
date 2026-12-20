"""templates_and_webdav

Revision ID: 20261220_0009
Revises: 20261212_0008
Create Date: 2026-12-20 11:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from app.core.rls import disable_tenant_rls_sql, enable_tenant_rls_sql

TENANT_TABLES = ["webdav_locks", "webdav_edit_tokens"]

revision: str = "20261220_0009"
down_revision: str | Sequence[str] | None = "20261212_0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "templates",
        sa.Column("access_scope", sa.String(length=32), nullable=False, server_default="organization"),
    )
    op.add_column(
        "templates",
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.add_column(
        "template_versions",
        sa.Column("original_filename", sa.String(length=255), nullable=True),
    )
    op.add_column(
        "template_versions",
        sa.Column("mime_type", sa.String(length=150), nullable=True),
    )
    op.add_column(
        "template_versions",
        sa.Column("change_note", sa.Text(), nullable=True),
    )

    op.add_column("documents", sa.Column("source_template_id", sa.Uuid(), nullable=True))
    op.add_column("documents", sa.Column("source_template_version_id", sa.Uuid(), nullable=True))
    op.add_column("document_versions", sa.Column("version_description", sa.Text(), nullable=True))
    op.add_column("contracts", sa.Column("source_template_version_id", sa.Uuid(), nullable=True))

    op.create_table(
        "webdav_locks",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("document_id", sa.Uuid(), nullable=False),
        sa.Column("lock_token", sa.String(length=128), nullable=False),
        sa.Column("owner_user_id", sa.Uuid(), nullable=False),
        sa.Column("owner_display_name", sa.String(length=200), nullable=False),
        sa.Column("owner_href", sa.Text(), nullable=True),
        sa.Column("scope", sa.String(length=32), nullable=False),
        sa.Column("depth", sa.String(length=16), nullable=False),
        sa.Column("timeout_seconds", sa.Integer(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("released_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["organization_id", "document_id"],
            ["documents.organization_id", "documents.id"],
            name="fk_webdav_locks_doc_org",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name=op.f("fk_webdav_locks_organization_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["owner_user_id"],
            ["users.id"],
            name=op.f("fk_webdav_locks_owner_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_webdav_locks")),
        sa.UniqueConstraint("lock_token", name="uq_webdav_locks_token"),
    )
    op.create_index(
        "idx_webdav_locks_org_doc", "webdav_locks", ["organization_id", "document_id"]
    )

    op.create_table(
        "webdav_edit_tokens",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("document_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("filename", sa.String(length=255), nullable=False),
        sa.Column("can_write", sa.Boolean(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["organization_id", "document_id"],
            ["documents.organization_id", "documents.id"],
            name="fk_webdav_tokens_doc_org",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name=op.f("fk_webdav_tokens_organization_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_webdav_tokens_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_webdav_edit_tokens")),
        sa.UniqueConstraint("token_hash", name="uq_webdav_edit_tokens_hash"),
    )
    op.create_index(
        "idx_webdav_tokens_org_doc", "webdav_edit_tokens", ["organization_id", "document_id"]
    )

    for table_name in TENANT_TABLES:
        op.execute(enable_tenant_rls_sql(table_name))


def downgrade() -> None:
    for table_name in reversed(TENANT_TABLES):
        op.execute(disable_tenant_rls_sql(table_name))
    op.drop_index("idx_webdav_tokens_org_doc", table_name="webdav_edit_tokens")
    op.drop_table("webdav_edit_tokens")
    op.drop_index("idx_webdav_locks_org_doc", table_name="webdav_locks")
    op.drop_table("webdav_locks")
    op.drop_column("contracts", "source_template_version_id")
    op.drop_column("document_versions", "version_description")
    op.drop_column("documents", "source_template_version_id")
    op.drop_column("documents", "source_template_id")
    op.drop_column("template_versions", "change_note")
    op.drop_column("template_versions", "mime_type")
    op.drop_column("template_versions", "original_filename")
    op.drop_column("templates", "archived_at")
    op.drop_column("templates", "access_scope")
