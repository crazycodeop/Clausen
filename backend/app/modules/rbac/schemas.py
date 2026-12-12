from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field


class PermissionItem(BaseModel):
    id: UUID
    code: str
    module: str
    resource: str
    action: str
    description: str | None


class RoleCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    slug: str | None = Field(default=None, max_length=100)
    description: str | None = None
    permission_codes: list[str] = Field(default_factory=list)


class RoleUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=100)
    description: str | None = None


class RolePermissionsUpdateRequest(BaseModel):
    permission_codes: list[str]


class RoleItem(BaseModel):
    id: UUID
    organization_id: UUID
    name: str
    slug: str
    description: str | None
    is_system: bool
    permission_codes: list[str] = Field(default_factory=list)
    created_at: datetime


class RoleAssignmentCreateRequest(BaseModel):
    membership_id: UUID
    role_id: UUID
    department_id: UUID | None = None


class RoleAssignmentItem(BaseModel):
    id: UUID
    organization_id: UUID
    membership_id: UUID
    role_id: UUID
    role_name: str
    department_id: UUID | None
    created_at: datetime


class ResourcePermissionCreateRequest(BaseModel):
    resource_type: str = Field(pattern="^(contract|document|template)$")
    resource_id: UUID
    subject_type: str = Field(pattern="^(user|department|role)$")
    subject_id: UUID
    permission_code: str
    effect: str = Field(pattern="^(allow|deny)$")
    expires_at: datetime | None = None


class ResourcePermissionItem(BaseModel):
    id: UUID
    organization_id: UUID
    resource_type: str
    resource_id: UUID
    subject_type: str
    subject_id: UUID
    permission_code: str
    effect: str
    expires_at: datetime | None
    created_at: datetime


class MyPermissionsResponse(BaseModel):
    is_owner: bool
    permissions: list[str]
