from datetime import date, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field


class CategoryCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    description: str | None = None


class CategoryUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=100)
    description: str | None = None
    is_active: bool | None = None


class CategoryItem(BaseModel):
    id: UUID
    organization_id: UUID
    name: str
    slug: str
    description: str | None
    is_system: bool
    is_active: bool


class StatusCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    semantic_group: str = Field(
        default="review",
        pattern="^(draft|review|negotiation|approval|signing|active|terminated|expired|archived)$",
    )
    color_token: str = Field(default="neutral", max_length=32)
    sort_order: int = 0
    is_default_initial: bool = False
    enforce_explicit_transitions: bool = False


class StatusUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=100)
    semantic_group: str | None = None
    color_token: str | None = None
    sort_order: int | None = None
    is_default_initial: bool | None = None
    enforce_explicit_transitions: bool | None = None
    is_active: bool | None = None


class StatusReorderRequest(BaseModel):
    status_ids: list[UUID]


class StatusItem(BaseModel):
    id: UUID
    organization_id: UUID
    name: str
    slug: str
    semantic_group: str
    color_token: str
    sort_order: int
    is_default_initial: bool
    enforce_explicit_transitions: bool
    is_active: bool


class TransitionRuleInput(BaseModel):
    from_status_id: UUID
    to_status_id: UUID
    requires_reason: bool = False
    required_permission_code: str | None = None


class TransitionRuleItem(BaseModel):
    id: UUID
    from_status_id: UUID
    to_status_id: UUID
    requires_reason: bool
    required_permission_code: str | None


class ContractPartyInput(BaseModel):
    counterparty_id: UUID
    party_role: str = Field(default="vendor", max_length=64)
    is_primary: bool = False


class ContractPartyItem(BaseModel):
    id: UUID
    counterparty_id: UUID
    counterparty_name: str
    party_role: str
    is_primary: bool


class ContractContactInput(BaseModel):
    counterparty_contact_id: UUID
    role_in_contract: str = Field(default="negotiator", max_length=64)


class ContractContactItem(BaseModel):
    id: UUID
    counterparty_contact_id: UUID
    full_name: str
    email: str | None
    phone: str | None = None
    counterparty_id: UUID | None = None
    organization_name: str | None = None
    party_role: str | None = None
    is_authorized_signatory: bool = False
    role_in_contract: str


class ContractRelationshipInput(BaseModel):
    related_contract_id: UUID
    relationship_type: str = Field(
        pattern="^(parent_sow|amendment|addendum|renewal|supersedes|related)$"
    )
    notes: str | None = None


class ContractRelationshipItem(BaseModel):
    id: UUID
    parent_contract_id: UUID
    child_contract_id: UUID
    relationship_type: str
    notes: str | None


class ContractCreateRequest(BaseModel):
    title: str = Field(min_length=2, max_length=300)
    description: str | None = None
    category_id: UUID | None = None
    status_id: UUID | None = None
    owner_user_id: UUID | None = None
    department_id: UUID | None = None
    contract_value: Decimal | None = None
    currency: str = Field(default="INR", min_length=3, max_length=3)
    effective_date: date | None = None
    expiry_date: date | None = None
    renewal_date: date | None = None
    notice_period_days: int | None = None
    auto_renew: bool = False
    governing_law: str | None = None
    signing_placement_mode: str = Field(default="footer", pattern="^(footer|custom)$")
    signature_fields: list[dict[str, Any]] = Field(default_factory=list)
    custom_metadata: dict[str, Any] = Field(default_factory=dict)
    parties: list[ContractPartyInput] = Field(default_factory=list)
    contacts: list[ContractContactInput] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    template_id: UUID | None = None
    template_variables: dict[str, Any] = Field(default_factory=dict)
    generate_draft_format: str = Field(default="docx", pattern="^(docx|pdf)$")


class ContractUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=300)
    description: str | None = None
    category_id: UUID | None = None
    owner_user_id: UUID | None = None
    department_id: UUID | None = None
    primary_document_id: UUID | None = None
    contract_value: Decimal | None = None
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    effective_date: date | None = None
    expiry_date: date | None = None
    renewal_date: date | None = None
    notice_period_days: int | None = None
    auto_renew: bool | None = None
    governing_law: str | None = None
    signing_placement_mode: str | None = Field(default=None, pattern="^(footer|custom)$")
    signature_fields: list[dict[str, Any]] | None = None
    risk_score: Decimal | None = None
    custom_metadata: dict[str, Any] | None = None
    tags: list[str] | None = None


class ContractTransitionRequest(BaseModel):
    target_status_id: UUID
    reason: str | None = None


class ContractLifecycleActionRequest(BaseModel):
    reason: str | None = None
    new_effective_date: date | None = None
    new_expiry_date: date | None = None
    new_contract_value: Decimal | None = None
    termination_date: date | None = None
    template_id: UUID | None = None
    title: str | None = None


class ContractStatusHistoryItem(BaseModel):
    id: UUID
    from_status_id: UUID | None
    from_status_name: str | None
    to_status_id: UUID
    to_status_name: str
    changed_by_user_id: UUID | None
    reason: str | None
    created_at: datetime


class ContractItem(BaseModel):
    id: UUID
    organization_id: UUID
    contract_number: str
    title: str
    description: str | None
    category_id: UUID
    category_name: str
    status_id: UUID
    status_name: str
    status_semantic_group: str
    status_color_token: str
    owner_user_id: UUID
    department_id: UUID | None
    primary_document_id: UUID | None
    template_id: UUID | None
    source_template_version_id: UUID | None = None
    source_template_name: str | None = None
    source_template_version_number: int | None = None
    contract_value: Decimal | None
    currency: str
    effective_date: date | None
    expiry_date: date | None
    renewal_date: date | None
    notice_period_days: int | None
    auto_renew: bool
    governing_law: str | None
    signing_placement_mode: str = "footer"
    signature_fields: list[dict[str, Any]] = Field(default_factory=list)
    risk_score: Decimal | None
    custom_metadata: dict[str, Any]
    parties: list[ContractPartyItem] = Field(default_factory=list)
    contacts: list[ContractContactItem] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    terminated_at: datetime | None
    termination_date: date | None = None
    termination_reason: str | None = None
    stopped_at: datetime | None = None
    stopped_by_user_id: UUID | None = None
    stop_reason: str | None = None
    archived_at: datetime | None
    created_at: datetime
    updated_at: datetime
