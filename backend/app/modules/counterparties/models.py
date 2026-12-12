from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.core.security import uuid7
from app.core.types import JSONBType


class Counterparty(Base):
    """External organization (vendor, customer, partner, landlord) with hierarchy & tax IDs."""

    __tablename__ = "counterparties"
    __table_args__ = (
        UniqueConstraint("organization_id", "id", name="uq_counterparties_org_id"),
        ForeignKeyConstraint(
            ["organization_id", "parent_counterparty_id"],
            ["counterparties.organization_id", "counterparties.id"],
            name="fk_counterparties_parent_org",
            ondelete="SET NULL",
        ),
        Index(
            "idx_counterparties_org_name_trgm",
            "legal_name",
            postgresql_using="gin",
            postgresql_ops={"legal_name": "gin_trgm_ops"},
        ),
        Index(
            "idx_counterparties_org_gstin",
            "organization_id",
            "gstin",
            postgresql_where=text("gstin IS NOT NULL"),
        ),
        Index(
            "idx_counterparties_org_pan",
            "organization_id",
            "pan",
            postgresql_where=text("pan IS NOT NULL"),
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    parent_counterparty_id: Mapped[UUID | None] = mapped_column(nullable=True)
    legal_name: Mapped[str] = mapped_column(String(255), nullable=False)
    trade_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    registration_number: Mapped[str | None] = mapped_column(String(100), nullable=True)
    gstin: Mapped[str | None] = mapped_column(String(32), nullable=True)
    pan: Mapped[str | None] = mapped_column(String(32), nullable=True)
    tax_id_other: Mapped[str | None] = mapped_column(String(64), nullable=True)
    registered_address: Mapped[dict] = mapped_column(JSONBType, nullable=False, default=dict)
    billing_address: Mapped[dict] = mapped_column(JSONBType, nullable=False, default=dict)
    country_code: Mapped[str | None] = mapped_column(String(2), nullable=True)
    industry: Mapped[str | None] = mapped_column(String(120), nullable=True)
    website: Mapped[str | None] = mapped_column(String(255), nullable=True)
    organization_type: Mapped[str] = mapped_column(String(64), nullable=False, default="vendor")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="active")
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    custom_fields: Mapped[dict] = mapped_column(JSONBType, nullable=False, default=dict)
    created_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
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


class CounterpartyContact(Base):
    """Unlimited POCs and authorized signatories for a counterparty organization."""

    __tablename__ = "counterparty_contacts"
    __table_args__ = (
        UniqueConstraint("organization_id", "id", name="uq_cp_contacts_org_id"),
        ForeignKeyConstraint(
            ["organization_id", "counterparty_id"],
            ["counterparties.organization_id", "counterparties.id"],
            name="fk_cp_contacts_counterparty_org",
            ondelete="CASCADE",
        ),
        Index("idx_cp_contacts_cp", "organization_id", "counterparty_id"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    counterparty_id: Mapped[UUID] = mapped_column(nullable=False)
    full_name: Mapped[str] = mapped_column(String(200), nullable=False)
    email: Mapped[str | None] = mapped_column(String(320), nullable=True)
    phone: Mapped[str | None] = mapped_column(String(50), nullable=True)
    designation: Mapped[str | None] = mapped_column(String(120), nullable=True)
    department: Mapped[str | None] = mapped_column(String(120), nullable=True)
    contact_type: Mapped[str] = mapped_column(String(64), nullable=False, default="business")
    is_primary: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_authorized_signatory: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
    )


Index(
    "idx_cp_contacts_email",
    CounterpartyContact.organization_id,
    func.lower(CounterpartyContact.email),
)
