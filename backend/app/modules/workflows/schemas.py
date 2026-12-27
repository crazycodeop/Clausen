from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field


class WorkflowCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    description: str | None = None
    trigger_type: str = Field(
        default="manual", pattern="^(manual|contract_created|status_changed|value_threshold)$"
    )
    trigger_config: dict[str, Any] = Field(default_factory=dict)


class WorkflowUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    description: str | None = None
    is_active: bool | None = None


class WorkflowNodeInput(BaseModel):
    node_key: str = Field(min_length=1, max_length=100)
    node_type: str = Field(
        pattern="^(trigger|approval|condition|notification|integration|action|end)$"
    )
    label: str = Field(min_length=1, max_length=150)
    position_x: float = 0.0
    position_y: float = 0.0
    config: dict[str, Any] = Field(default_factory=dict)


class WorkflowEdgeInput(BaseModel):
    source_key: str
    target_key: str
    condition_branch: str = "default"
    label: str | None = None


class DraftGraphRequest(BaseModel):
    viewport_state: dict[str, Any] = Field(default_factory=dict)
    nodes: list[WorkflowNodeInput]
    edges: list[WorkflowEdgeInput]


class ManualApprovalCreateRequest(BaseModel):
    title: str = Field(default="Contract Approval", max_length=200)
    review_type: str = Field(default="approval", pattern="^(review|approval)$")
    instructions: str | None = Field(default=None, max_length=2000)
    document_version_id: UUID | None = None
    approval_stage: str = Field(
        default="creation",
        pattern="^(creation|editing|signing|clause_deviation)$",
    )
    lock_editing: bool = False
    approval_mode: str = Field(
        default="sequential", pattern="^(single|sequential|parallel_all|parallel_any)$"
    )
    approver_user_ids: list[UUID] = Field(min_length=1)
    sla_hours: int | None = None
    escalate_to_user_id: UUID | None = None


class ApprovalDecisionInput(BaseModel):
    decision: str = Field(pattern="^(approved|rejected|revision_requested)$")
    comments: str | None = None


class ApprovalDelegateInput(BaseModel):
    delegate_to_user_id: UUID
    comments: str | None = None
