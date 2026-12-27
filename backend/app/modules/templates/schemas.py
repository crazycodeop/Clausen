from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field


class ClauseCreateRequest(BaseModel):
    title: str = Field(min_length=2, max_length=200)
    category: str = Field(default="general", max_length=64)
    variant_label: str = Field(default="standard", pattern="^(standard|fallback|strict)$")
    content_html: str = ""
    content_json: dict[str, Any] = Field(default_factory=dict)
    content_text: str = ""


class ClauseVersionCreateRequest(BaseModel):
    variant_label: str = Field(default="standard", pattern="^(standard|fallback|strict)$")
    content_html: str = ""
    content_json: dict[str, Any] = Field(default_factory=dict)
    content_text: str = ""


class ClauseUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=200)
    category: str | None = None
    is_active: bool | None = None


class ClauseVersionItem(BaseModel):
    id: UUID
    clause_id: UUID
    version_number: int
    variant_label: str
    content_html: str
    content_json: dict[str, Any]
    content_text: str
    placeholders: list[str]
    created_at: datetime


class ClauseItem(BaseModel):
    id: UUID
    organization_id: UUID
    title: str
    category: str
    is_active: bool
    current_version: ClauseVersionItem | None = None
    created_at: datetime


class TemplateVariableSpec(BaseModel):
    key: str = Field(min_length=1, max_length=100)
    label: str | None = None
    type: str = Field(
        default="text",
        pattern="^(text|textarea|number|currency|date|select|counterparty|organization)$",
    )
    required: bool = False
    options: list[str] = Field(default_factory=list)
    default: str | None = None
    contract_field: str | None = None
    description: str | None = None


class TemplateCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    description: str | None = None
    category_id: UUID | None = None
    template_format: str = Field(default="tiptap", pattern="^(tiptap|docx)$")
    access_scope: str = Field(default="organization", pattern="^(organization|restricted)$")
    content_json: dict[str, Any] = Field(default_factory=dict)
    content_html: str = ""
    docx_document_version_id: UUID | None = None
    variables_schema: list[TemplateVariableSpec] = Field(default_factory=list)
    change_note: str | None = None
    ignore_duplicate_warning: bool = False


class TemplateDuplicateCandidate(BaseModel):
    id: UUID
    name: str
    category_name: str | None = None
    template_format: str
    version_number: int = 1
    match_reason: str
    similarity_score: float
    is_exact_file: bool = False


class TemplateDuplicateCheckRequest(BaseModel):
    name: str = ""
    category_id: UUID | None = None
    content_html: str = ""
    content_json: dict[str, Any] = Field(default_factory=dict)
    content_text: str = ""
    exclude_template_id: UUID | None = None


class TemplateVersionCreateRequest(BaseModel):
    content_json: dict[str, Any] = Field(default_factory=dict)
    content_html: str = ""
    docx_document_version_id: UUID | None = None
    variables_schema: list[TemplateVariableSpec] = Field(default_factory=list)
    change_note: str | None = None


class TemplateUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    description: str | None = None
    category_id: UUID | None = None
    access_scope: str | None = Field(default=None, pattern="^(organization|restricted)$")
    is_active: bool | None = None


class TemplateVersionItem(BaseModel):
    id: UUID
    template_id: UUID
    version_number: int
    content_json: dict[str, Any]
    content_html: str
    docx_document_version_id: UUID | None
    original_filename: str | None = None
    mime_type: str | None = None
    change_note: str | None = None
    variables_schema: list[dict[str, Any]]
    created_at: datetime


class TemplateItem(BaseModel):
    id: UUID
    organization_id: UUID
    name: str
    description: str | None
    category_id: UUID | None
    category_name: str | None = None
    template_format: str
    access_scope: str = "organization"
    is_active: bool
    archived_at: datetime | None = None
    current_version: TemplateVersionItem | None = None
    created_at: datetime
    updated_at: datetime | None = None


class TemplatePreviewRequest(BaseModel):
    contract_id: UUID | None = None
    variables: dict[str, Any] = Field(default_factory=dict)


class TemplatePreviewResponse(BaseModel):
    rendered_html: str
    rendered_text: str
    placeholders: list[str]
    missing_variables: list[str]


class TemplateGenerateRequest(BaseModel):
    contract_id: UUID | None = None
    document_title: str | None = None
    output_format: str = Field(default="docx", pattern="^(pdf|docx)$")
    variables: dict[str, Any] = Field(default_factory=dict)
    strict_required: bool = True


class TemplatePreviewFileRequest(BaseModel):
    version_id: UUID | None = None
    output_format: str = Field(default="docx", pattern="^(pdf|docx)$")
    variables: dict[str, Any] = Field(default_factory=dict)
