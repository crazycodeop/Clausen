from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.core.security import uuid7
from app.core.types import JSONBType


class Clause(Base):
    """Reusable legal clause entity with versioned variants."""

    __tablename__ = "clauses"
    __table_args__ = (UniqueConstraint("organization_id", "id", name="uq_clauses_org_id"),)

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    category: Mapped[str] = mapped_column(String(64), nullable=False, default="general")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    current_version_id: Mapped[UUID | None] = mapped_column(nullable=True)
    created_by_user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
    )


class ClauseVersion(Base):
    """Immutable version of a clause (standard, fallback, strict)."""

    __tablename__ = "clause_versions"
    __table_args__ = (
        UniqueConstraint("organization_id", "id", name="uq_clause_versions_org_id"),
        UniqueConstraint(
            "organization_id", "clause_id", "version_number", name="uq_clause_ver_num"
        ),
        ForeignKeyConstraint(
            ["organization_id", "clause_id"],
            ["clauses.organization_id", "clauses.id"],
            name="fk_cv_clause_org",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    clause_id: Mapped[UUID] = mapped_column(nullable=False)
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    variant_label: Mapped[str] = mapped_column(String(32), nullable=False, default="standard")
    content_html: Mapped[str] = mapped_column(Text, nullable=False, default="")
    content_json: Mapped[dict] = mapped_column(JSONBType, nullable=False, default=dict)
    content_text: Mapped[str] = mapped_column(Text, nullable=False, default="")
    placeholders: Mapped[list] = mapped_column(JSONBType, nullable=False, default=list)
    created_by_user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )


class Template(Base):
    """Contract template supporting TipTap structured content or .docx templates."""

    __tablename__ = "templates"
    __table_args__ = (
        UniqueConstraint("organization_id", "id", name="uq_templates_org_id"),
        ForeignKeyConstraint(
            ["organization_id", "category_id"],
            ["contract_categories.organization_id", "contract_categories.id"],
            name="fk_templates_category_org",
            ondelete="SET NULL",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    category_id: Mapped[UUID | None] = mapped_column(nullable=True)
    template_format: Mapped[str] = mapped_column(String(32), nullable=False, default="tiptap")
    current_version_id: Mapped[UUID | None] = mapped_column(nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    access_scope: Mapped[str] = mapped_column(String(32), nullable=False, default="organization")
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by_user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
    )


class TemplateVersion(Base):
    """Immutable template version with TipTap JSON or DOCX reference and variable schema."""

    __tablename__ = "template_versions"
    __table_args__ = (
        UniqueConstraint("organization_id", "id", name="uq_template_versions_org_id"),
        UniqueConstraint(
            "organization_id", "template_id", "version_number", name="uq_template_ver_num"
        ),
        ForeignKeyConstraint(
            ["organization_id", "template_id"],
            ["templates.organization_id", "templates.id"],
            name="fk_tv_template_org",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    template_id: Mapped[UUID] = mapped_column(nullable=False)
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    content_json: Mapped[dict] = mapped_column(JSONBType, nullable=False, default=dict)
    content_html: Mapped[str] = mapped_column(Text, nullable=False, default="")
    docx_document_version_id: Mapped[UUID | None] = mapped_column(nullable=True)
    original_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    mime_type: Mapped[str | None] = mapped_column(String(150), nullable=True)
    change_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    variables_schema: Mapped[list] = mapped_column(JSONBType, nullable=False, default=list)
    created_by_user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
