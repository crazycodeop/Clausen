from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field


class OrganizationCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    legal_name: str | None = Field(default=None, max_length=255)
    industry: str | None = Field(default=None, max_length=100)
    country_code: str | None = Field(default=None, min_length=2, max_length=2)
    default_currency: str = Field(default="INR", min_length=3, max_length=3)
    timezone: str = Field(default="UTC", max_length=64)
    contract_number_prefix: str = Field(default="CON", min_length=2, max_length=32)


class OrganizationUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    legal_name: str | None = Field(default=None, max_length=255)
    industry: str | None = Field(default=None, max_length=100)
    country_code: str | None = Field(default=None, min_length=2, max_length=2)
    default_currency: str | None = Field(default=None, min_length=3, max_length=3)
    timezone: str | None = Field(default=None, max_length=64)
    contract_number_prefix: str | None = Field(default=None, min_length=2, max_length=32)
    settings: dict[str, Any] | None = None


class OrganizationDetail(BaseModel):
    id: UUID
    name: str
    slug: str
    legal_name: str | None
    industry: str | None
    country_code: str | None
    default_currency: str
    timezone: str
    contract_number_prefix: str
    contract_number_seq: int
    storage_quota_bytes: int
    storage_used_bytes: int
    settings: dict[str, Any]
    status: str
    created_at: datetime


class DepartmentCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    code: str | None = Field(default=None, max_length=50)
    parent_department_id: UUID | None = None
    head_user_id: UUID | None = None


class DepartmentUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=150)
    code: str | None = Field(default=None, max_length=50)
    parent_department_id: UUID | None = None
    head_user_id: UUID | None = None


class DepartmentItem(BaseModel):
    id: UUID
    organization_id: UUID
    parent_department_id: UUID | None
    name: str
    code: str | None
    head_user_id: UUID | None
    created_at: datetime


class MemberItem(BaseModel):
    id: UUID
    user_id: UUID
    email: str
    full_name: str
    status: str
    is_owner: bool
    job_title: str | None
    user_type: str = "Team Member"
    roles: list[str] = Field(default_factory=list)
    role_slugs: list[str] = Field(default_factory=list)
    permissions: list[str] = Field(default_factory=list)
    email_verified: bool = False
    mfa_enabled: bool = False
    last_login_at: datetime | None = None
    department_ids: list[UUID] = Field(default_factory=list)
    joined_at: datetime


class MemberUpdateRequest(BaseModel):
    status: str | None = Field(default=None, pattern="^(active|suspended|removed)$")
    job_title: str | None = Field(default=None, max_length=150)
    role_id: UUID | None = None
    department_ids: list[UUID] | None = None


class InvitationCreateRequest(BaseModel):
    email: EmailStr
    role_ids: list[UUID] = Field(default_factory=list)
    department_ids: list[UUID] = Field(default_factory=list)


class InvitationItem(BaseModel):
    id: UUID
    organization_id: UUID
    email: str
    role_ids: list[UUID]
    department_ids: list[UUID]
    status: str
    expires_at: datetime
    accepted_at: datetime | None
    created_at: datetime


class InvitationAcceptRequest(BaseModel):
    token: str = Field(min_length=10)
