from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.core.security import uuid7
from app.core.types import JSONBType


class SignatureProvider(Base):
    """Tenant e-signature provider profile (Sandbox, DocuSign, Leegality, Digio, eMudhra)."""

    __tablename__ = "signature_providers"
    __table_args__ = (UniqueConstraint("organization_id", "id", name="uq_sig_providers_org_id"),)

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    provider_code: Mapped[str] = mapped_column(String(50), nullable=False)
    display_name: Mapped[str] = mapped_column(String(120), nullable=False)
    environment: Mapped[str] = mapped_column(String(16), nullable=False, default="sandbox")
    credential_id: Mapped[UUID | None] = mapped_column(nullable=True)
    settings: Mapped[dict] = mapped_column(JSONBType, nullable=False, default=dict)
    is_default: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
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


class SignatureRequest(Base):
    """Outbound e-signature envelope attached to a contract & immutable document version."""

    __tablename__ = "signature_requests"
    __table_args__ = (
        UniqueConstraint("organization_id", "id", name="uq_sig_req_org_id"),
        ForeignKeyConstraint(
            ["organization_id", "contract_id"],
            ["contracts.organization_id", "contracts.id"],
            name="fk_sr_contract_org",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["organization_id", "document_version_id"],
            ["document_versions.organization_id", "document_versions.id"],
            name="fk_sr_doc_ver_org",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["organization_id", "signature_provider_id"],
            ["signature_providers.organization_id", "signature_providers.id"],
            name="fk_sr_provider_org",
            ondelete="RESTRICT",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    contract_id: Mapped[UUID] = mapped_column(nullable=False)
    document_version_id: Mapped[UUID] = mapped_column(nullable=False)
    signature_provider_id: Mapped[UUID] = mapped_column(nullable=False)
    provider_envelope_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    signing_order: Mapped[str] = mapped_column(String(32), nullable=False, default="sequential")
    signing_placement_mode: Mapped[str] = mapped_column(
        String(16), nullable=False, default="footer"
    )
    signature_fields_snapshot: Mapped[list] = mapped_column(JSONBType, nullable=False, default=list)
    is_sandbox: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="sent")
    signed_document_version_id: Mapped[UUID | None] = mapped_column(nullable=True)
    certificate_document_version_id: Mapped[UUID | None] = mapped_column(nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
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


class SignatureParticipant(Base):
    """Participant (signer/approver/cc) on a signature request."""

    __tablename__ = "signature_participants"
    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "signature_request_id"],
            ["signature_requests.organization_id", "signature_requests.id"],
            name="fk_sp_req_org",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    signature_request_id: Mapped[UUID] = mapped_column(nullable=False)
    participant_type: Mapped[str] = mapped_column(String(32), nullable=False, default="external")
    user_id: Mapped[UUID | None] = mapped_column(nullable=True)
    counterparty_contact_id: Mapped[UUID | None] = mapped_column(nullable=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    email: Mapped[str] = mapped_column(String(320), nullable=False)
    role: Mapped[str] = mapped_column(String(32), nullable=False, default="signer")
    routing_order: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="sent")
    signed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    provider_recipient_id: Mapped[str | None] = mapped_column(String(200), nullable=True)
    access_token_hash: Mapped[str | None] = mapped_column(String(64), nullable=True, unique=True)
    access_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    post_sign_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    viewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    otp_required: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    otp_code_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    otp_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    otp_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    signature_data: Mapped[dict | None] = mapped_column(JSONBType, nullable=True)
    decline_reason: Mapped[str | None] = mapped_column(String(1000), nullable=True)


class SignatureEvent(Base):
    """Append-only provider status / webhook event for a signature request."""

    __tablename__ = "signature_events"
    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "signature_request_id"],
            ["signature_requests.organization_id", "signature_requests.id"],
            name="fk_se_req_org",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    signature_request_id: Mapped[UUID] = mapped_column(nullable=False)
    participant_id: Mapped[UUID | None] = mapped_column(nullable=True)
    event_type: Mapped[str] = mapped_column(String(64), nullable=False)
    provider_event_id: Mapped[str] = mapped_column(String(200), nullable=False)
    raw_payload: Mapped[dict] = mapped_column(JSONBType, nullable=False, default=dict)
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
