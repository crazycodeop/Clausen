from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field


class UploadIntentRequest(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    document_type: str = Field(default="contract_draft", max_length=64)
    classification: str = Field(default="internal", max_length=64)
    contract_id: UUID | None = None
    filename: str = Field(min_length=1, max_length=255)
    mime_type: str = Field(min_length=3, max_length=150)
    file_size_bytes: int = Field(gt=0, le=104_857_600)
    sha256_checksum: str = Field(min_length=64, max_length=64)


class NewVersionUploadIntentRequest(BaseModel):
    filename: str = Field(min_length=1, max_length=255)
    mime_type: str = Field(min_length=3, max_length=150)
    file_size_bytes: int = Field(gt=0, le=104_857_600)
    sha256_checksum: str = Field(min_length=64, max_length=64)


class UploadIntentResponse(BaseModel):
    document_id: UUID
    version_id: UUID
    version_number: int
    upload_url: str
    storage_key: str
    headers: dict[str, str]


class DocumentVersionItem(BaseModel):
    id: UUID
    document_id: UUID
    version_number: int
    original_filename: str
    mime_type: str
    file_size_bytes: int
    sha256_checksum: str
    upload_status: str
    processing_status: str
    ocr_applied: bool
    page_count: int | None
    extracted_text: str | None
    source_type: str
    draft_stage: str = "internal_draft"
    ai_summary: str | None = None
    ai_summary_status: str = "none"
    ai_summary_generated_at: datetime | None = None
    ai_summary_model: str | None = None
    version_description: str | None = None
    restored_from_version_id: UUID | None
    rendered_pdf_status: str = "none"
    rendered_pdf_page_count: int | None = None
    rendered_pdf_error: str | None = None
    uploaded_by_user_id: UUID | None = None
    created_at: datetime


class DocumentItem(BaseModel):
    id: UUID
    organization_id: UUID
    contract_id: UUID | None
    title: str
    document_type: str
    classification: str
    current_version_id: UUID | None
    current_version_number: int
    source_template_id: UUID | None = None
    source_template_version_id: UUID | None = None
    current_version: DocumentVersionItem | None = None
    created_at: datetime
    updated_at: datetime


class DocumentUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=300)
    document_type: str | None = None
    classification: str | None = None
    contract_id: UUID | None = None


class DownloadUrlResponse(BaseModel):
    download_url: str
    filename: str
    mime_type: str
    expires_in_seconds: int


class PreviewPdfUrlResponse(BaseModel):
    download_url: str
    filename: str
    mime_type: str = "application/pdf"
    page_count: int | None = None
    status: str = "ready"
    expires_in_seconds: int = 300


class DiffHunk(BaseModel):
    op: str
    from_lines: list[str]
    to_lines: list[str]


class DocumentCompareResponse(BaseModel):
    document_id: UUID
    from_version: int
    to_version: int
    additions: int
    deletions: int
    hunks: list[DiffHunk]


class DocumentCommentCreateRequest(BaseModel):
    body: str = Field(min_length=1, max_length=5000)
    parent_comment_id: UUID | None = None
    mentions: list[UUID] = Field(default_factory=list)


class DocumentCommentItem(BaseModel):
    id: UUID
    document_id: UUID
    document_version_id: UUID
    parent_comment_id: UUID | None
    author_user_id: UUID | None
    external_author_name: str | None
    body: str
    status: str
    created_at: datetime


class DocumentAnnotationCreateRequest(BaseModel):
    annotation_type: str = Field(
        pattern="^(highlight|comment|redline_insert|redline_delete|redact_mark)$"
    )
    page_number: int | None = None
    anchor_data: dict[str, Any] = Field(default_factory=dict)
    suggested_text: str | None = None
    comment_id: UUID | None = None


class DocumentAnnotationItem(BaseModel):
    id: UUID
    document_version_id: UUID
    annotation_type: str
    page_number: int | None
    anchor_data: dict[str, Any]
    suggested_text: str | None
    author_user_id: UUID | None
    created_at: datetime


class CounterpartyDocumentLinkRequest(BaseModel):
    document_id: UUID
    document_category: str = Field(default="kyc", max_length=64)
