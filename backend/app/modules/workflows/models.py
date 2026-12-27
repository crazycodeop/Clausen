from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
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


class Workflow(Base):
    """Organization-scoped configurable automation & approval workflow definition."""

    __tablename__ = "workflows"
    __table_args__ = (UniqueConstraint("organization_id", "id", name="uq_workflows_org_id"),)

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    trigger_type: Mapped[str] = mapped_column(String(32), nullable=False, default="manual")
    trigger_config: Mapped[dict] = mapped_column(JSONBType, nullable=False, default=dict)
    active_version_id: Mapped[UUID | None] = mapped_column(nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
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


class WorkflowVersion(Base):
    """Immutable workflow version pinned by running workflow instances."""

    __tablename__ = "workflow_versions"
    __table_args__ = (
        UniqueConstraint("organization_id", "id", name="uq_workflow_versions_org_id"),
        UniqueConstraint(
            "organization_id", "workflow_id", "version_number", name="uq_workflow_ver_num"
        ),
        ForeignKeyConstraint(
            ["organization_id", "workflow_id"],
            ["workflows.organization_id", "workflows.id"],
            name="fk_wv_workflow_org",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    workflow_id: Mapped[UUID] = mapped_column(nullable=False)
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    is_published: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    viewport_state: Mapped[dict] = mapped_column(JSONBType, nullable=False, default=dict)
    created_by_user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )


class WorkflowNode(Base):
    """Visual workflow node inside a workflow version."""

    __tablename__ = "workflow_nodes"
    __table_args__ = (
        UniqueConstraint("organization_id", "id", name="uq_workflow_nodes_org_id"),
        UniqueConstraint(
            "organization_id", "workflow_version_id", "node_key", name="uq_wf_node_key"
        ),
        ForeignKeyConstraint(
            ["organization_id", "workflow_version_id"],
            ["workflow_versions.organization_id", "workflow_versions.id"],
            name="fk_wn_version_org",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    workflow_version_id: Mapped[UUID] = mapped_column(nullable=False)
    node_key: Mapped[str] = mapped_column(String(100), nullable=False)
    node_type: Mapped[str] = mapped_column(String(32), nullable=False)
    label: Mapped[str] = mapped_column(String(150), nullable=False)
    position_x: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    position_y: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    config: Mapped[dict] = mapped_column(JSONBType, nullable=False, default=dict)


class WorkflowEdge(Base):
    """Directed edge between workflow nodes with branch condition."""

    __tablename__ = "workflow_edges"
    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "workflow_version_id"],
            ["workflow_versions.organization_id", "workflow_versions.id"],
            name="fk_we_version_org",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["organization_id", "source_node_id"],
            ["workflow_nodes.organization_id", "workflow_nodes.id"],
            name="fk_we_src_org",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["organization_id", "target_node_id"],
            ["workflow_nodes.organization_id", "workflow_nodes.id"],
            name="fk_we_tgt_org",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    workflow_version_id: Mapped[UUID] = mapped_column(nullable=False)
    source_node_id: Mapped[UUID] = mapped_column(nullable=False)
    target_node_id: Mapped[UUID] = mapped_column(nullable=False)
    condition_branch: Mapped[str] = mapped_column(String(64), nullable=False, default="default")
    label: Mapped[str | None] = mapped_column(String(100), nullable=True)


class WorkflowInstance(Base):
    """Running or completed workflow execution bound to a contract and immutable version."""

    __tablename__ = "workflow_instances"
    __table_args__ = (
        UniqueConstraint("organization_id", "id", name="uq_workflow_instances_org_id"),
        ForeignKeyConstraint(
            ["organization_id", "workflow_id"],
            ["workflows.organization_id", "workflows.id"],
            name="fk_wi_workflow_org",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["organization_id", "workflow_version_id"],
            ["workflow_versions.organization_id", "workflow_versions.id"],
            name="fk_wi_version_org",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["organization_id", "contract_id"],
            ["contracts.organization_id", "contracts.id"],
            name="fk_wi_contract_org",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    workflow_id: Mapped[UUID] = mapped_column(nullable=False)
    workflow_version_id: Mapped[UUID] = mapped_column(nullable=False)
    contract_id: Mapped[UUID] = mapped_column(nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="running")
    context_data: Mapped[dict] = mapped_column(JSONBType, nullable=False, default=dict)
    started_by_user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class WorkflowStepExecution(Base):
    """Individual node execution trace inside a workflow instance."""

    __tablename__ = "workflow_step_executions"
    __table_args__ = (
        UniqueConstraint("organization_id", "id", name="uq_wf_step_exec_org_id"),
        ForeignKeyConstraint(
            ["organization_id", "workflow_instance_id"],
            ["workflow_instances.organization_id", "workflow_instances.id"],
            name="fk_wse_instance_org",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["organization_id", "workflow_node_id"],
            ["workflow_nodes.organization_id", "workflow_nodes.id"],
            name="fk_wse_node_org",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    workflow_instance_id: Mapped[UUID] = mapped_column(nullable=False)
    workflow_node_id: Mapped[UUID] = mapped_column(nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending")
    input_data: Mapped[dict] = mapped_column(JSONBType, nullable=False, default=dict)
    output_data: Mapped[dict] = mapped_column(JSONBType, nullable=False, default=dict)
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)


class ApprovalRequest(Base):
    """Human approval gate (either inside a workflow or standalone manual approval)."""

    __tablename__ = "approval_requests"
    __table_args__ = (
        UniqueConstraint("organization_id", "id", name="uq_approval_req_org_id"),
        ForeignKeyConstraint(
            ["organization_id", "contract_id"],
            ["contracts.organization_id", "contracts.id"],
            name="fk_ar_contract_org",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    contract_id: Mapped[UUID] = mapped_column(nullable=False)
    workflow_instance_id: Mapped[UUID | None] = mapped_column(nullable=True)
    workflow_step_execution_id: Mapped[UUID | None] = mapped_column(nullable=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False, default="Contract Approval")
    review_type: Mapped[str] = mapped_column(String(24), nullable=False, default="approval")
    instructions: Mapped[str | None] = mapped_column(Text, nullable=True)
    document_version_id: Mapped[UUID | None] = mapped_column(nullable=True)
    approval_stage: Mapped[str] = mapped_column(String(32), nullable=False, default="creation")
    lock_editing: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    approval_mode: Mapped[str] = mapped_column(String(32), nullable=False, default="sequential")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending")
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    escalated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    escalate_to_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    requested_by_user_id: Mapped[UUID] = mapped_column(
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


class ApprovalDecision(Base):
    """Per-approver decision item supporting sequential order and delegation."""

    __tablename__ = "approval_decisions"
    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "approval_request_id"],
            ["approval_requests.organization_id", "approval_requests.id"],
            name="fk_ad_req_org",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid7)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    approval_request_id: Mapped[UUID] = mapped_column(nullable=False)
    approver_user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    delegated_from_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    sequence_order: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    decision: Mapped[str] = mapped_column(String(32), nullable=False, default="pending")
    comments: Mapped[str | None] = mapped_column(Text, nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
