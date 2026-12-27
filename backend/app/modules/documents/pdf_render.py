"""Canonical PDF rendering and caching for DocumentVersion records.

Converts DOCX/DOC/ODT/RTF versions via LibreOffice once, stores the resulting
PDF immutably in object storage alongside the source version, and lets preview,
download, stamp-paper merging, and execution all consume the exact same PDF.
"""

import asyncio
import contextlib
import io
import logging
from datetime import UTC, datetime
from uuid import UUID

from pypdf import PdfReader
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.exceptions import AppError
from app.modules.documents.models import DocumentVersion
from app.modules.documents.stamp_builder import (
    convert_docx_to_pdf_bytes,
    is_office_convertible,
)

logger = logging.getLogger(__name__)


def build_rendered_pdf_key(version: DocumentVersion) -> str:
    return (
        f"orgs/{version.organization_id}/documents/{version.document_id}"
        f"/v{version.version_number}/rendered_{version.id}.pdf"
    )


def enqueue_version_pdf_render(version_id: UUID) -> None:
    """Best-effort enqueue of canonical PDF rendering in Celery worker."""
    try:
        from app.tasks.celery_app import render_document_version_pdf

        render_document_version_pdf.delay(str(version_id))
    except Exception as exc:
        logger.warning("Could not enqueue PDF render for version %s: %s", version_id, exc)


async def ensure_version_rendered_pdf(
    db: AsyncSession,
    version: DocumentVersion,
    *,
    force: bool = False,
) -> bytes | None:
    """Return canonical PDF bytes for a version, rendering & caching on demand if needed.

    - Native PDFs return their original bytes and mark status='native'.
    - Office documents convert via hardened LibreOffice, store to S3, update version
      metadata (rendered_pdf_key, rendered_pdf_page_count, page_count), and return bytes.
    - Non-convertible files return None.
    - Conversion errors are recorded on the version and raised as AppError so callers
      never silently serve degraded plain-text PDFs.
    """
    from app.modules.documents import service as doc_service

    # Native PDF: source itself is the canonical PDF
    if version.mime_type == "application/pdf" or (
        version.original_filename or ""
    ).lower().endswith(".pdf"):
        raw = await asyncio.to_thread(
            doc_service._read_s3_object, version.storage_bucket, version.storage_key
        )
        if version.rendered_pdf_status != "native":
            version.rendered_pdf_status = "native"
            with contextlib.suppress(Exception):
                version.rendered_pdf_page_count = len(PdfReader(io.BytesIO(raw)).pages)
            version.rendered_pdf_generated_at = datetime.now(UTC)
            await db.flush()
        return raw

    if not is_office_convertible(version.mime_type, version.original_filename):
        return None

    # Return cached canonical PDF when already ready
    if (
        not force
        and version.rendered_pdf_status == "ready"
        and version.rendered_pdf_bucket
        and version.rendered_pdf_key
    ):
        try:
            cached = await asyncio.to_thread(
                doc_service._read_s3_object,
                version.rendered_pdf_bucket,
                version.rendered_pdf_key,
            )
            if cached.startswith(b"%PDF-"):
                return cached
        except Exception:
            logger.warning(
                "Cached rendered PDF missing for version %s; regenerating.", version.id
            )

    # Render fresh via hardened LibreOffice
    source_bytes = await asyncio.to_thread(
        doc_service._read_s3_object, version.storage_bucket, version.storage_key
    )
    try:
        pdf_bytes = await asyncio.to_thread(
            convert_docx_to_pdf_bytes, source_bytes, version.original_filename
        )
        pdf_pages = len(PdfReader(io.BytesIO(pdf_bytes)).pages)
        pdf_key = build_rendered_pdf_key(version)
        await asyncio.to_thread(
            doc_service._write_s3_object,
            settings.s3_bucket_name,
            pdf_key,
            pdf_bytes,
            "application/pdf",
        )
        version.rendered_pdf_bucket = settings.s3_bucket_name
        version.rendered_pdf_key = pdf_key
        version.rendered_pdf_status = "ready"
        version.rendered_pdf_error = None
        version.rendered_pdf_page_count = pdf_pages
        version.rendered_pdf_generated_at = datetime.now(UTC)
        # Keep document page_count aligned with exact rendered PDF pagination
        version.page_count = pdf_pages
        await db.flush()
        return pdf_bytes
    except AppError as exc:
        version.rendered_pdf_status = "failed"
        version.rendered_pdf_error = exc.message[:500]
        await db.flush()
        raise
    except Exception as exc:
        version.rendered_pdf_status = "failed"
        version.rendered_pdf_error = str(exc)[:500]
        await db.flush()
        raise AppError(
            f"PDF rendering failed: {exc}",
            code="PDF_CONVERSION_FAILED",
            status_code=500,
        ) from exc
