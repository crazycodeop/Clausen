from datetime import UTC, datetime
from uuid import UUID

from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    Float,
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


class AIConfiguration(Base):
    """Per-organization LLM and embedding model configuration and monthly token budget."""

    __tablename__ = "ai_configurations"
    __table_args__ = (UniqueConstraint("organization_id", name="uq_ai_config_org"),)

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    llm_provider: Mapped[str] = mapped_column(String(64), nullable=False, default="groq")
    llm_credential_id: Mapped[UUID | None] = mapped_column(nullable=True)
    default_chat_model: Mapped[str] = mapped_column(
        String(120), nullable=False, default="openai/gpt-oss-20b"
    )
    default_extraction_model: Mapped[str] = mapped_column(
        String(120), nullable=False, default="openai/gpt-oss-120b"
    )
    embedding_provider: Mapped[str | None] = mapped_column(String(64), nullable=True)
    embedding_credential_id: Mapped[UUID | None] = mapped_column(nullable=True)
    embedding_model: Mapped[str | None] = mapped_column(String(120), nullable=True)
    embedding_dimensions: Mapped[int] = mapped_column(Integer, nullable=False, default=768)
    monthly_token_budget: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    tokens_used_current_month: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
    )


class AIPrompt(Base):
    """Versioned AI system/task prompt templates."""

    __tablename__ = "ai_prompts"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=True
    )
    prompt_key: Mapped[str] = mapped_column(String(100), nullable=False)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    system_prompt: Mapped[str] = mapped_column(Text, nullable=False)
    user_template: Mapped[str] = mapped_column(Text, nullable=False)
    output_schema: Mapped[dict] = mapped_column(JSONBType, nullable=False, default=dict)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )


class AITask(Base):
    """Tracks AI extraction/analysis/drafting tasks, token usage, and human verification."""

    __tablename__ = "ai_tasks"
    __table_args__ = (UniqueConstraint("organization_id", "id", name="uq_ai_tasks_org_id"),)

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    contract_id: Mapped[UUID | None] = mapped_column(nullable=True)
    document_version_id: Mapped[UUID | None] = mapped_column(nullable=True)
    task_type: Mapped[str] = mapped_column(String(64), nullable=False)
    provider_used: Mapped[str] = mapped_column(String(64), nullable=False)
    model_used: Mapped[str] = mapped_column(String(120), nullable=False)
    prompt_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="completed")
    input_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    output_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    result_payload: Mapped[dict] = mapped_column(JSONBType, nullable=False, default=dict)
    verification_status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="unreviewed"
    )
    verified_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by_user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class AIConversation(Base):
    """Contract-scoped or repository-wide AI Q&A conversation."""

    __tablename__ = "ai_conversations"
    __table_args__ = (UniqueConstraint("organization_id", "id", name="uq_ai_conv_org_id"),)

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    scope_type: Mapped[str] = mapped_column(String(32), nullable=False, default="contract")
    contract_id: Mapped[UUID | None] = mapped_column(nullable=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False, default="Contract Q&A")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
    )


class AIMessage(Base):
    """Message in an AI conversation with grounded document/page citations."""

    __tablename__ = "ai_messages"
    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "conversation_id"],
            ["ai_conversations.organization_id", "ai_conversations.id"],
            name="fk_aim_conv_org",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    conversation_id: Mapped[UUID] = mapped_column(nullable=False)
    role: Mapped[str] = mapped_column(String(32), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    citations: Mapped[list] = mapped_column(JSONBType, nullable=False, default=list)
    model_used: Mapped[str | None] = mapped_column(String(120), nullable=True)
    tokens_used: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )


class DocumentChunk(Base):
    """Page-aware chunked text segments with tsvector lexical search index."""

    __tablename__ = "document_chunks"
    __table_args__ = (
        UniqueConstraint("organization_id", "id", name="uq_doc_chunks_org_id"),
        UniqueConstraint(
            "organization_id", "document_version_id", "chunk_index", name="uq_doc_chunk_ver_idx"
        ),
        ForeignKeyConstraint(
            ["organization_id", "document_id"],
            ["documents.organization_id", "documents.id"],
            name="fk_dchunk_doc_org",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["organization_id", "document_version_id"],
            ["document_versions.organization_id", "document_versions.id"],
            name="fk_dchunk_ver_org",
            ondelete="CASCADE",
        ),
        Index("idx_doc_chunks_search_gin", "search_vector", postgresql_using="gin"),
        Index("idx_doc_chunks_doc_ver", "organization_id", "document_version_id"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    document_id: Mapped[UUID] = mapped_column(nullable=False)
    document_version_id: Mapped[UUID] = mapped_column(nullable=False)
    contract_id: Mapped[UUID | None] = mapped_column(nullable=True)
    chunk_index: Mapped[int] = mapped_column(Integer, nullable=False)
    page_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    section_heading: Mapped[str | None] = mapped_column(String(255), nullable=True)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    token_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    search_vector: Mapped[str | None] = mapped_column(TSVectorType, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )


class DocumentEmbedding(Base):
    """768-dim pgvector embedding indexed with HNSW cosine similarity."""

    __tablename__ = "document_embeddings"
    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "chunk_id"],
            ["document_chunks.organization_id", "document_chunks.id"],
            name="fk_de_chunk_org",
            ondelete="CASCADE",
        ),
        Index(
            "idx_doc_embeddings_hnsw",
            "embedding",
            postgresql_using="hnsw",
            postgresql_ops={"embedding": "vector_cosine_ops"},
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    chunk_id: Mapped[UUID] = mapped_column(nullable=False)
    embedding_provider: Mapped[str] = mapped_column(String(64), nullable=False)
    embedding_model: Mapped[str] = mapped_column(String(120), nullable=False)
    dimensions: Mapped[int] = mapped_column(Integer, nullable=False, default=768)
    embedding: Mapped[list[float]] = mapped_column(Vector(768), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )


class AIPlaybook(Base):
    """Organization legal review playbook defining rule positions."""

    __tablename__ = "ai_playbooks"
    __table_args__ = (UniqueConstraint("organization_id", "id", name="uq_ai_playbooks_org_id"),)

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    category_id: Mapped[UUID | None] = mapped_column(nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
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


class AIPlaybookRule(Base):
    """Individual rule inside an AI legal playbook."""

    __tablename__ = "ai_playbook_rules"
    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "playbook_id"],
            ["ai_playbooks.organization_id", "ai_playbooks.id"],
            name="fk_apr_playbook_org",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    playbook_id: Mapped[UUID] = mapped_column(nullable=False)
    rule_title: Mapped[str] = mapped_column(String(200), nullable=False)
    rule_category: Mapped[str] = mapped_column(String(64), nullable=False, default="general")
    preferred_position: Mapped[str] = mapped_column(Text, nullable=False)
    fallback_position: Mapped[str | None] = mapped_column(Text, nullable=True)
    severity: Mapped[str] = mapped_column(String(32), nullable=False, default="medium")
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)


class AIPlaybookRun(Base):
    """Recorded evaluation run of an AI playbook against a contract."""

    __tablename__ = "ai_playbook_runs"
    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "playbook_id"],
            ["ai_playbooks.organization_id", "ai_playbooks.id"],
            name="fk_aprun_playbook_org",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    playbook_id: Mapped[UUID] = mapped_column(nullable=False)
    contract_id: Mapped[UUID] = mapped_column(nullable=False)
    document_version_id: Mapped[UUID | None] = mapped_column(nullable=True)
    ai_task_id: Mapped[UUID | None] = mapped_column(nullable=True)
    overall_score: Mapped[float] = mapped_column(Float, nullable=False, default=100.0)
    findings: Mapped[list] = mapped_column(JSONBType, nullable=False, default=list)
    created_by_user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
