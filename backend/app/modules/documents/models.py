from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.core.security import uuid7
from app.core.types import JSONBType, TSVectorType


class Document(Base):
    """Independent, versioned document entity attachable to contracts or counterparties."""

    __tablename__ = "documents"
    __table_args__ = (
        UniqueConstraint("organization_id", "id", name="uq_documents_org_id"),
        ForeignKeyConstraint(
            ["organization_id", "contract_id"],
            ["contracts.organization_id", "contracts.id"],
            name="fk_documents_contract_org",
            ondelete="SET NULL",
        ),
        Index("idx_documents_org_contract", "organization_id", "contract_id"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    contract_id: Mapped[UUID | None] = mapped_column(nullable=True)
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    document_type: Mapped[str] = mapped_column(String(64), nullable=False, default="contract_draft")
    classification: Mapped[str] = mapped_column(String(64), nullable=False, default="internal")
    current_version_id: Mapped[UUID | None] = mapped_column(nullable=True)
    current_version_number: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    source_template_id: Mapped[UUID | None] = mapped_column(nullable=True)
    source_template_version_id: Mapped[UUID | None] = mapped_column(nullable=True)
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
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class DocumentVersion(Base):
    """Immutable binary version stored in S3/RustFS/R2 with extracted text and FTS."""

    __tablename__ = "document_versions"
    __table_args__ = (
        UniqueConstraint("organization_id", "id", name="uq_doc_versions_org_id"),
        UniqueConstraint(
            "organization_id", "document_id", "version_number", name="uq_doc_version_num"
        ),
        ForeignKeyConstraint(
            ["organization_id", "document_id"],
            ["documents.organization_id", "documents.id"],
            name="fk_doc_versions_doc_org",
            ondelete="CASCADE",
        ),
        Index("idx_doc_versions_search_gin", "search_vector", postgresql_using="gin"),
        Index("idx_doc_versions_sha", "organization_id", "sha256_checksum"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    document_id: Mapped[UUID] = mapped_column(nullable=False)
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(150), nullable=False)
    file_size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
    storage_bucket: Mapped[str] = mapped_column(String(120), nullable=False)
    storage_key: Mapped[str] = mapped_column(String(512), nullable=False)
    sha256_checksum: Mapped[str] = mapped_column(String(64), nullable=False)
    upload_status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending_upload")
    processing_status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending")
    ocr_applied: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    page_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    extracted_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    search_vector: Mapped[str | None] = mapped_column(TSVectorType, nullable=True)
    source_type: Mapped[str] = mapped_column(String(32), nullable=False, default="upload")
    draft_stage: Mapped[str] = mapped_column(String(32), nullable=False, default="internal_draft")
    ai_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    ai_summary_status: Mapped[str] = mapped_column(String(24), nullable=False, default="none")
    ai_summary_generated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    ai_summary_model: Mapped[str | None] = mapped_column(String(120), nullable=True)
    version_description: Mapped[str | None] = mapped_column(Text, nullable=True)
    restored_from_version_id: Mapped[UUID | None] = mapped_column(nullable=True)
    rendered_pdf_bucket: Mapped[str | None] = mapped_column(String(120), nullable=True)
    rendered_pdf_key: Mapped[str | None] = mapped_column(String(512), nullable=True)
    rendered_pdf_status: Mapped[str] = mapped_column(String(24), nullable=False, default="none")
    rendered_pdf_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    rendered_pdf_page_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rendered_pdf_generated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    uploaded_by_user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )


class DocumentComment(Base):
    """Inline comment thread tied to a specific document version."""

    __tablename__ = "document_comments"
    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "document_id"],
            ["documents.organization_id", "documents.id"],
            name="fk_dc_doc_org",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["organization_id", "document_version_id"],
            ["document_versions.organization_id", "document_versions.id"],
            name="fk_dc_ver_org",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    document_id: Mapped[UUID] = mapped_column(nullable=False)
    document_version_id: Mapped[UUID] = mapped_column(nullable=False)
    parent_comment_id: Mapped[UUID | None] = mapped_column(nullable=True)
    author_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    external_author_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    mentions: Mapped[list] = mapped_column(JSONBType, nullable=False, default=list)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="open")
    resolved_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
    )


class DocumentAnnotation(Base):
    """Spatial PDF or text-offset redline annotation tied to a document version."""

    __tablename__ = "document_annotations"
    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "document_version_id"],
            ["document_versions.organization_id", "document_versions.id"],
            name="fk_da_ver_org",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    document_version_id: Mapped[UUID] = mapped_column(nullable=False)
    annotation_type: Mapped[str] = mapped_column(String(32), nullable=False)
    page_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    anchor_data: Mapped[dict] = mapped_column(JSONBType, nullable=False, default=dict)
    suggested_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    comment_id: Mapped[UUID | None] = mapped_column(nullable=True)
    author_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )


class CounterpartyDocument(Base):
    """Associates KYC/tax/compliance documents with a counterparty."""

    __tablename__ = "counterparty_documents"
    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "counterparty_id"],
            ["counterparties.organization_id", "counterparties.id"],
            name="fk_cpd_cp_org",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["organization_id", "document_id"],
            ["documents.organization_id", "documents.id"],
            name="fk_cpd_doc_org",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    counterparty_id: Mapped[UUID] = mapped_column(nullable=False)
    document_id: Mapped[UUID] = mapped_column(nullable=False)
    document_category: Mapped[str] = mapped_column(String(64), nullable=False, default="kyc")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )


class ContractAppendix(Base):
    """Ordered PDF appendices merged into a contract's final agreement PDF."""

    __tablename__ = "contract_appendices"
    __table_args__ = (
        UniqueConstraint(
            "organization_id", "contract_id", "document_id", name="uq_contract_appendix_doc"
        ),
        ForeignKeyConstraint(
            ["organization_id", "contract_id"],
            ["contracts.organization_id", "contracts.id"],
            name="fk_ca_contract_org",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["organization_id", "document_id"],
            ["documents.organization_id", "documents.id"],
            name="fk_ca_document_org",
            ondelete="CASCADE",
        ),
        Index(
            "idx_contract_appendices_org_contract",
            "organization_id",
            "contract_id",
            "sort_order",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    contract_id: Mapped[UUID] = mapped_column(nullable=False)
    document_id: Mapped[UUID] = mapped_column(nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    include_in_merge: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
