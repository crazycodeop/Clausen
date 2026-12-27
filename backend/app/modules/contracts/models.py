from datetime import UTC, date, datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.core.security import uuid7
from app.core.types import JSONBType, TSVectorType


class ContractCategory(Base):
    """Organization-specific contract categories (NDA, MSA, SLA, Custom, etc.)."""

    __tablename__ = "contract_categories"
    __table_args__ = (
        UniqueConstraint("organization_id", "id", name="uq_contract_categories_org_id"),
        UniqueConstraint("organization_id", "slug", name="uq_contract_categories_slug"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    slug: Mapped[str] = mapped_column(String(100), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_system: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )


class ContractStatus(Base):
    """Organization-configurable lifecycle status with optional strict transition rules."""

    __tablename__ = "contract_statuses"
    __table_args__ = (
        UniqueConstraint("organization_id", "id", name="uq_contract_statuses_org_id"),
        UniqueConstraint("organization_id", "slug", name="uq_contract_statuses_slug"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    slug: Mapped[str] = mapped_column(String(100), nullable=False)
    semantic_group: Mapped[str] = mapped_column(String(32), nullable=False, default="draft")
    color_token: Mapped[str] = mapped_column(String(32), nullable=False, default="neutral")
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_default_initial: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    enforce_explicit_transitions: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
    )


class ContractStatusTransition(Base):
    """Optional explicit transition matrix used when enforce_explicit_transitions=True."""

    __tablename__ = "contract_status_transitions"
    __table_args__ = (
        UniqueConstraint(
            "organization_id", "from_status_id", "to_status_id", name="uq_status_transition"
        ),
        ForeignKeyConstraint(
            ["organization_id", "from_status_id"],
            ["contract_statuses.organization_id", "contract_statuses.id"],
            name="fk_cst_from_status_org",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["organization_id", "to_status_id"],
            ["contract_statuses.organization_id", "contract_statuses.id"],
            name="fk_cst_to_status_org",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    from_status_id: Mapped[UUID] = mapped_column(nullable=False)
    to_status_id: Mapped[UUID] = mapped_column(nullable=False)
    requires_reason: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    required_permission_code: Mapped[str | None] = mapped_column(String(120), nullable=True)


class Contract(Base):
    """Core multi-tenant contract entity."""

    __tablename__ = "contracts"
    __table_args__ = (
        UniqueConstraint("organization_id", "id", name="uq_contracts_org_id"),
        UniqueConstraint("organization_id", "contract_number", name="uq_contracts_org_number"),
        ForeignKeyConstraint(
            ["organization_id", "category_id"],
            ["contract_categories.organization_id", "contract_categories.id"],
            name="fk_contracts_category_org",
        ),
        ForeignKeyConstraint(
            ["organization_id", "status_id"],
            ["contract_statuses.organization_id", "contract_statuses.id"],
            name="fk_contracts_status_org",
        ),
        ForeignKeyConstraint(
            ["organization_id", "department_id"],
            ["departments.organization_id", "departments.id"],
            name="fk_contracts_department_org",
            ondelete="SET NULL",
        ),
        Index("idx_contracts_org_status", "organization_id", "status_id"),
        Index(
            "idx_contracts_org_expiry",
            "organization_id",
            "expiry_date",
            postgresql_where=text("deleted_at IS NULL"),
        ),
        Index(
            "idx_contracts_org_renewal",
            "organization_id",
            "renewal_date",
            postgresql_where=text("deleted_at IS NULL"),
        ),
        Index("idx_contracts_org_owner", "organization_id", "owner_user_id"),
        Index("idx_contracts_search_gin", "search_vector", postgresql_using="gin"),
        Index("idx_contracts_custom_meta_gin", "custom_metadata", postgresql_using="gin"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    contract_number: Mapped[str] = mapped_column(String(64), nullable=False)
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    category_id: Mapped[UUID] = mapped_column(nullable=False)
    status_id: Mapped[UUID] = mapped_column(nullable=False)
    owner_user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    department_id: Mapped[UUID | None] = mapped_column(nullable=True)
    primary_document_id: Mapped[UUID | None] = mapped_column(nullable=True)
    final_pdf_document_id: Mapped[UUID | None] = mapped_column(nullable=True)
    authoritative_merged_pdf: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    template_id: Mapped[UUID | None] = mapped_column(nullable=True)
    source_template_version_id: Mapped[UUID | None] = mapped_column(nullable=True)
    contract_value: Mapped[Decimal | None] = mapped_column(Numeric(18, 2), nullable=True)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="INR")
    effective_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    expiry_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    renewal_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    notice_period_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    auto_renew: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    governing_law: Mapped[str | None] = mapped_column(String(150), nullable=True)
    signing_placement_mode: Mapped[str] = mapped_column(
        String(16), nullable=False, default="footer"
    )
    signature_fields: Mapped[list] = mapped_column(JSONBType, nullable=False, default=list)
    risk_score: Mapped[Decimal | None] = mapped_column(Numeric(5, 2), nullable=True)
    custom_metadata: Mapped[dict] = mapped_column(JSONBType, nullable=False, default=dict)
    search_vector: Mapped[str | None] = mapped_column(TSVectorType, nullable=True)
    created_by_user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    terminated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    termination_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    termination_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    stopped_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    stopped_by_user_id: Mapped[UUID | None] = mapped_column(nullable=True)
    stop_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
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


class ContractParty(Base):
    """Links one or more counterparties to a contract with role metadata."""

    __tablename__ = "contract_parties"
    __table_args__ = (
        UniqueConstraint(
            "organization_id", "contract_id", "counterparty_id", name="uq_contract_party"
        ),
        ForeignKeyConstraint(
            ["organization_id", "contract_id"],
            ["contracts.organization_id", "contracts.id"],
            name="fk_cp_contract_org",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["organization_id", "counterparty_id"],
            ["counterparties.organization_id", "counterparties.id"],
            name="fk_cp_counterparty_org",
            ondelete="RESTRICT",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    contract_id: Mapped[UUID] = mapped_column(nullable=False)
    counterparty_id: Mapped[UUID] = mapped_column(nullable=False)
    party_role: Mapped[str] = mapped_column(String(64), nullable=False, default="vendor")
    is_primary: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )


class ContractContact(Base):
    """Links specific counterparty contacts to a contract."""

    __tablename__ = "contract_contacts"
    __table_args__ = (
        UniqueConstraint(
            "organization_id", "contract_id", "counterparty_contact_id", name="uq_contract_contact"
        ),
        ForeignKeyConstraint(
            ["organization_id", "contract_id"],
            ["contracts.organization_id", "contracts.id"],
            name="fk_cc_contract_org",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["organization_id", "counterparty_contact_id"],
            ["counterparty_contacts.organization_id", "counterparty_contacts.id"],
            name="fk_cc_contact_org",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    contract_id: Mapped[UUID] = mapped_column(nullable=False)
    counterparty_contact_id: Mapped[UUID] = mapped_column(nullable=False)
    role_in_contract: Mapped[str] = mapped_column(String(64), nullable=False, default="negotiator")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )


class ContractStatusHistory(Base):
    """Append-only history of contract lifecycle transitions."""

    __tablename__ = "contract_status_history"
    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "contract_id"],
            ["contracts.organization_id", "contracts.id"],
            name="fk_csh_contract_org",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["organization_id", "from_status_id"],
            ["contract_statuses.organization_id", "contract_statuses.id"],
            name="fk_csh_from_status_org",
        ),
        ForeignKeyConstraint(
            ["organization_id", "to_status_id"],
            ["contract_statuses.organization_id", "contract_statuses.id"],
            name="fk_csh_to_status_org",
        ),
        Index("idx_status_history_contract", "organization_id", "contract_id", "created_at"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    contract_id: Mapped[UUID] = mapped_column(nullable=False)
    from_status_id: Mapped[UUID | None] = mapped_column(nullable=True)
    to_status_id: Mapped[UUID] = mapped_column(nullable=False)
    changed_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    workflow_instance_id: Mapped[UUID | None] = mapped_column(nullable=True)
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )


class ContractRelationship(Base):
    """Parent-child, amendment, addendum, renewal, or superseded contract relationships."""

    __tablename__ = "contract_relationships"
    __table_args__ = (
        UniqueConstraint(
            "organization_id",
            "parent_contract_id",
            "child_contract_id",
            "relationship_type",
            name="uq_contract_rel",
        ),
        ForeignKeyConstraint(
            ["organization_id", "parent_contract_id"],
            ["contracts.organization_id", "contracts.id"],
            name="fk_cr_parent_org",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["organization_id", "child_contract_id"],
            ["contracts.organization_id", "contracts.id"],
            name="fk_cr_child_org",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    parent_contract_id: Mapped[UUID] = mapped_column(nullable=False)
    child_contract_id: Mapped[UUID] = mapped_column(nullable=False)
    relationship_type: Mapped[str] = mapped_column(String(50), nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )


class ContractTag(Base):
    """Organization-scoped reusable tags for contracts."""

    __tablename__ = "contract_tags"
    __table_args__ = (UniqueConstraint("organization_id", "id", name="uq_contract_tags_org_id"),)

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    color: Mapped[str] = mapped_column(String(32), nullable=False, default="neutral")


Index(
    "uq_contract_tags_org_name",
    ContractTag.organization_id,
    func.lower(ContractTag.name),
    unique=True,
)


class ContractTagAssignment(Base):
    """Many-to-many contract tag assignment."""

    __tablename__ = "contract_tag_assignments"
    __table_args__ = (
        UniqueConstraint("organization_id", "contract_id", "tag_id", name="uq_contract_tag_assign"),
        ForeignKeyConstraint(
            ["organization_id", "contract_id"],
            ["contracts.organization_id", "contracts.id"],
            name="fk_cta_contract_org",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["organization_id", "tag_id"],
            ["contract_tags.organization_id", "contract_tags.id"],
            name="fk_cta_tag_org",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    contract_id: Mapped[UUID] = mapped_column(nullable=False)
    tag_id: Mapped[UUID] = mapped_column(nullable=False)


class ContractFollower(Base):
    """Internal stakeholder following a contract for notifications and visibility."""

    __tablename__ = "contract_followers"
    __table_args__ = (
        UniqueConstraint("organization_id", "contract_id", "user_id", name="uq_contract_follower"),
        ForeignKeyConstraint(
            ["organization_id", "contract_id"],
            ["contracts.organization_id", "contracts.id"],
            name="fk_cf_contract_org",
            ondelete="CASCADE",
        ),
        Index("idx_contract_followers_org_contract", "organization_id", "contract_id"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    contract_id: Mapped[UUID] = mapped_column(nullable=False)
    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    added_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )


class ClauseDeviation(Base):
    """Clause-level deviation from standard terms requiring stakeholder approval."""

    __tablename__ = "clause_deviations"
    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "contract_id"],
            ["contracts.organization_id", "contracts.id"],
            name="fk_cdev_contract_org",
            ondelete="CASCADE",
        ),
        Index("idx_clause_deviations_org_contract", "organization_id", "contract_id"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    contract_id: Mapped[UUID] = mapped_column(nullable=False)
    document_version_id: Mapped[UUID | None] = mapped_column(nullable=True)
    clause_title: Mapped[str] = mapped_column(String(200), nullable=False)
    clause_reference: Mapped[str | None] = mapped_column(String(100), nullable=True)
    standard_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    proposed_text: Mapped[str] = mapped_column(Text, nullable=False)
    impact_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    severity: Mapped[str] = mapped_column(String(32), nullable=False, default="medium")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending_approval")
    assigned_approver_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    decision_remarks: Mapped[str | None] = mapped_column(Text, nullable=True)
    decided_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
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
