from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field


class DuplicateCheckRequest(BaseModel):
    legal_name: str = Field(min_length=2, max_length=255)
    gstin: str | None = Field(default=None, max_length=32)
    pan: str | None = Field(default=None, max_length=32)
    exclude_id: UUID | None = None


class DuplicateCandidate(BaseModel):
    id: UUID
    legal_name: str
    gstin: str | None
    pan: str | None
    match_reason: str
    similarity_score: float


class CounterpartyCreateRequest(BaseModel):
    parent_counterparty_id: UUID | None = None
    legal_name: str = Field(min_length=2, max_length=255)
    trade_name: str | None = Field(default=None, max_length=255)
    registration_number: str | None = Field(default=None, max_length=100)
    gstin: str | None = Field(default=None, max_length=32)
    pan: str | None = Field(default=None, max_length=32)
    tax_id_other: str | None = Field(default=None, max_length=64)
    registered_address: dict[str, Any] = Field(default_factory=dict)
    billing_address: dict[str, Any] = Field(default_factory=dict)
    country_code: str | None = Field(default=None, min_length=2, max_length=2)
    industry: str | None = Field(default=None, max_length=120)
    website: str | None = Field(default=None, max_length=255)
    organization_type: str = Field(default="vendor", max_length=64)
    status: str = Field(default="active", max_length=32)
    notes: str | None = None
    custom_fields: dict[str, Any] = Field(default_factory=dict)
    ignore_duplicate_warning: bool = False


class CounterpartyUpdateRequest(BaseModel):
    parent_counterparty_id: UUID | None = None
    legal_name: str | None = Field(default=None, min_length=2, max_length=255)
    trade_name: str | None = None
    registration_number: str | None = None
    gstin: str | None = None
    pan: str | None = None
    tax_id_other: str | None = None
    registered_address: dict[str, Any] | None = None
    billing_address: dict[str, Any] | None = None
    country_code: str | None = Field(default=None, min_length=2, max_length=2)
    industry: str | None = None
    website: str | None = None
    organization_type: str | None = None
    status: str | None = None
    notes: str | None = None
    custom_fields: dict[str, Any] | None = None


class CounterpartyContactCreateRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=200)
    email: EmailStr | None = None
    phone: str | None = Field(default=None, max_length=50)
    designation: str | None = Field(default=None, max_length=120)
    department: str | None = Field(default=None, max_length=120)
    contact_type: str = Field(default="business", max_length=64)
    is_primary: bool = False
    is_authorized_signatory: bool = False
    notes: str | None = None


class CounterpartyContactUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=200)
    email: EmailStr | None = None
    phone: str | None = None
    designation: str | None = None
    department: str | None = None
    contact_type: str | None = None
    is_primary: bool | None = None
    is_authorized_signatory: bool | None = None
    is_active: bool | None = None
    notes: str | None = None


class CounterpartyContactItem(BaseModel):
    id: UUID
    organization_id: UUID
    counterparty_id: UUID
    full_name: str
    email: str | None
    phone: str | None
    designation: str | None
    department: str | None
    contact_type: str
    is_primary: bool
    is_authorized_signatory: bool
    is_active: bool
    notes: str | None
    created_at: datetime


class CounterpartyItem(BaseModel):
    id: UUID
    organization_id: UUID
    parent_counterparty_id: UUID | None
    legal_name: str
    trade_name: str | None
    registration_number: str | None
    gstin: str | None
    pan: str | None
    tax_id_other: str | None
    registered_address: dict[str, Any]
    billing_address: dict[str, Any]
    country_code: str | None
    industry: str | None
    website: str | None
    organization_type: str
    status: str
    notes: str | None
    custom_fields: dict[str, Any]
    contacts_count: int = 0
    created_at: datetime
    updated_at: datetime
