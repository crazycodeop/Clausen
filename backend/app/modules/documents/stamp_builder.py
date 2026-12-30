"""Stamp paper PDF validation, first-page merging, and Review/Approval stamp rendering.

Uses pypdf (already installed) and reportlab (already installed).
Strictly excludes supporting documents from the merged agreement output.
"""

import html
import io
import logging
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any

from pypdf import PdfReader, PdfWriter
from reportlab.lib import colors
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import HRFlowable, Paragraph, SimpleDocTemplate, Spacer

from app.core.exceptions import AppError

logger = logging.getLogger(__name__)

OFFICE_CONVERTIBLE_SUFFIXES = frozenset({".docx", ".doc", ".odt", ".rtf"})


def is_office_convertible(mime_type: str | None, filename: str | None) -> bool:
    """Return True when the document should be rendered to PDF via LibreOffice."""
    mime = (mime_type or "").lower()
    if mime in (
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/msword",
        "application/vnd.oasis.opendocument.text",
        "application/rtf",
        "text/rtf",
    ):
        return True
    suffix = Path(filename or "").suffix.lower()
    return suffix in OFFICE_CONVERTIBLE_SUFFIXES


def validate_stamp_paper_pdf(data: bytes) -> int:
    """Validate uploaded stamp paper bytes as a real, readable PDF. Returns page count."""
    if not data or not data.startswith(b"%PDF-"):
        raise AppError(
            "Stamp paper must be a valid PDF file.",
            code="INVALID_STAMP_PAPER_PDF",
            status_code=422,
        )
    try:
        reader = PdfReader(io.BytesIO(data))
        page_count = len(reader.pages)
        if page_count < 1:
            raise ValueError("Empty PDF")
        return page_count
    except Exception as exc:
        raise AppError(
            f"Uploaded stamp paper PDF could not be read: {exc}",
            code="INVALID_STAMP_PAPER_PDF",
            status_code=422,
        ) from exc


def _render_text_agreement_pdf(
    *,
    title: str,
    contract_number: str,
    text: str,
) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=LETTER, title=title)
    styles = getSampleStyleSheet()
    story: list[Any] = [
        Paragraph(html.escape(f"{contract_number} — {title}"), styles["Title"]),
        HRFlowable(width="100%", thickness=0.75, color=colors.HexColor("#262422")),
        Spacer(1, 10),
    ]
    for line in (text or title).splitlines():
        cleaned = line.strip()
        if cleaned:
            story.append(Paragraph(html.escape(cleaned), styles["Normal"]))
            story.append(Spacer(1, 3))
        else:
            story.append(Spacer(1, 6))
    doc.build(story)
    return buf.getvalue()


def convert_docx_to_pdf_bytes(data: bytes, filename: str = "agreement.docx") -> bytes:
    """Convert DOCX/DOC/ODT/RTF bytes to PDF using headless LibreOffice with isolated profile.

    Raises AppError instead of silently degrading formatting.
    """
    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    if not soffice:
        logger.error("LibreOffice executable not found in container.")
        raise AppError(
            "PDF conversion service is unavailable (LibreOffice not installed).",
            code="PDF_CONVERSION_UNAVAILABLE",
            status_code=503,
        )
    if not data:
        raise AppError(
            "Cannot convert an empty document to PDF.",
            code="PDF_CONVERSION_FAILED",
            status_code=422,
        )
    suffix = Path(filename or "agreement.docx").suffix.lower()
    if suffix not in OFFICE_CONVERTIBLE_SUFFIXES:
        suffix = ".docx"
    try:
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            src_path = tmp / f"input{suffix}"
            profile_dir = tmp / "lo_profile"
            profile_dir.mkdir(parents=True, exist_ok=True)
            src_path.write_bytes(data)
            proc = subprocess.run(
                [
                    soffice,
                    f"-env:UserInstallation=file://{profile_dir}",
                    "--headless",
                    "--norestore",
                    "--nodefault",
                    "--nolockcheck",
                    "--convert-to",
                    "pdf:writer_pdf_Export",
                    "--outdir",
                    str(tmp),
                    str(src_path),
                ],
                capture_output=True,
                text=True,
                timeout=60,
                check=False,
            )
            pdf_path = tmp / "input.pdf"
            if proc.returncode == 0 and pdf_path.exists():
                pdf_bytes = pdf_path.read_bytes()
                if pdf_bytes.startswith(b"%PDF-"):
                    # Sanity check readable PDF
                    reader = PdfReader(io.BytesIO(pdf_bytes))
                    if len(reader.pages) >= 1:
                        return pdf_bytes
            logger.error(
                "LibreOffice PDF conversion failed (rc=%s) for %s: stdout=%r stderr=%r",
                proc.returncode,
                filename,
                (proc.stdout or "")[:500],
                (proc.stderr or "")[:500],
            )
            raise AppError(
                "Could not convert the document to PDF with exact formatting. Please retry.",
                code="PDF_CONVERSION_FAILED",
                status_code=503,
            )
    except AppError:
        raise
    except subprocess.TimeoutExpired as exc:
        logger.error("LibreOffice PDF conversion timed out for %s", filename)
        raise AppError(
            "PDF conversion timed out. Please retry in a moment.",
            code="PDF_CONVERSION_TIMEOUT",
            status_code=504,
        ) from exc
    except Exception as exc:
        logger.exception("Unexpected error converting %s to PDF", filename)
        raise AppError(
            f"PDF conversion failed: {exc}",
            code="PDF_CONVERSION_FAILED",
            status_code=500,
        ) from exc


def _convert_docx_to_pdf_bytes(data: bytes, filename: str = "agreement.docx") -> bytes | None:
    """Backward-compatible wrapper returning None on conversion failure."""
    try:
        return convert_docx_to_pdf_bytes(data, filename)
    except AppError:
        return None


def build_final_agreement_pdf(
    *,
    title: str,
    contract_number: str,
    main_bytes: bytes,
    main_mime: str,
    main_extracted_text: str,
    main_filename: str = "agreement.docx",
    stamp_paper_bytes: bytes | None = None,
    appendix_pdfs: list[bytes] | None = None,
    allow_text_fallback: bool = False,
) -> bytes:
    """Merge [stamp_paper] + [main agreement] + [ordered appendices].

    Supporting documents NOT explicitly passed via `appendix_pdfs` are strictly excluded.
    By default, Office documents must convert cleanly via LibreOffice rather than silently
    degrading to plain text.
    """
    writer = PdfWriter()

    # 1. Stamp paper ALWAYS goes first (Page 1..N)
    if stamp_paper_bytes:
        sp_reader = PdfReader(io.BytesIO(stamp_paper_bytes))
        for pg in sp_reader.pages:
            writer.add_page(pg)

    # 2. Main agreement pages (native PDF -> LibreOffice PDF -> optional explicit fallback)
    if main_mime == "application/pdf" and main_bytes.startswith(b"%PDF-"):
        main_reader = PdfReader(io.BytesIO(main_bytes))
        for pg in main_reader.pages:
            writer.add_page(pg)
    elif is_office_convertible(main_mime, main_filename):
        try:
            converted = convert_docx_to_pdf_bytes(main_bytes, main_filename)
        except AppError:
            if not allow_text_fallback:
                raise
            converted = _render_text_agreement_pdf(
                title=title,
                contract_number=contract_number,
                text=main_extracted_text or title,
            )
        cv_reader = PdfReader(io.BytesIO(converted))
        for pg in cv_reader.pages:
            writer.add_page(pg)
    else:
        fallback_pdf = _render_text_agreement_pdf(
            title=title,
            contract_number=contract_number,
            text=main_extracted_text or title,
        )
        fb_reader = PdfReader(io.BytesIO(fallback_pdf))
        for pg in fb_reader.pages:
            writer.add_page(pg)

    # 3. Explicitly selected and ordered appendix PDFs
    for app_pdf in appendix_pdfs or []:
        if app_pdf and app_pdf.startswith(b"%PDF-"):
            ap_reader = PdfReader(io.BytesIO(app_pdf))
            for pg in ap_reader.pages:
                writer.add_page(pg)

    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


async def build_effective_contract_pdf(
    db: object,
    *,
    organization_id: object,
    contract: object,
) -> tuple[bytes, str, bool]:
    """Return the authoritative PDF bytes for review, approval, signing, and download.

    Always prepends the latest Stamp Paper PDF (when attached) as Page 1..N, followed
    by the main agreement (canonical rendered PDF) and any included appendices.
    """
    import asyncio
    from pathlib import Path

    from sqlalchemy import select

    from app.modules.documents import service as doc_service
    from app.modules.documents.models import ContractAppendix, Document, DocumentVersion
    from app.modules.documents.pdf_render import ensure_version_rendered_pdf

    docs = (
        (
            await db.execute(
                select(Document)
                .where(
                    Document.organization_id == organization_id,
                    Document.contract_id == contract.id,
                    Document.deleted_at.is_(None),
                )
                .order_by(Document.updated_at.desc())
            )
        )
        .scalars()
        .all()
    )
    docs_by_id = {d.id: d for d in docs}
    main_doc = next((d for d in docs if d.id == contract.primary_document_id), None) or next(
        (d for d in docs if d.document_type == "contract_draft"), None
    )
    if not main_doc or not main_doc.current_version_id:
        raise AppError("No main agreement document attached to this contract.", status_code=404)

    main_ver = await db.get(DocumentVersion, main_doc.current_version_id)
    if not main_ver:
        raise AppError("Main agreement version not found.", status_code=404)

    canonical_pdf = await ensure_version_rendered_pdf(db, main_ver, force=False)
    if canonical_pdf is not None:
        main_bytes = canonical_pdf
        main_mime = "application/pdf"
    else:
        main_bytes = await asyncio.to_thread(
            doc_service._read_s3_object, main_ver.storage_bucket, main_ver.storage_key
        )
        main_mime = main_ver.mime_type

    stamp_doc = next((d for d in docs if d.document_type == "stamp_paper"), None)
    stamp_bytes = None
    if stamp_doc and stamp_doc.current_version_id:
        sv = await db.get(DocumentVersion, stamp_doc.current_version_id)
        if sv:
            stamp_bytes = await asyncio.to_thread(
                doc_service._read_s3_object, sv.storage_bucket, sv.storage_key
            )

    appendix_rows = (
        (
            await db.execute(
                select(ContractAppendix)
                .where(
                    ContractAppendix.organization_id == organization_id,
                    ContractAppendix.contract_id == contract.id,
                    ContractAppendix.include_in_merge.is_(True),
                )
                .order_by(ContractAppendix.sort_order.asc(), ContractAppendix.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    appendix_pdfs: list[bytes] = []
    for arow in appendix_rows:
        adoc = docs_by_id.get(arow.document_id)
        if not adoc or not adoc.current_version_id:
            continue
        aver = await db.get(DocumentVersion, adoc.current_version_id)
        if not aver or aver.mime_type != "application/pdf":
            continue
        abytes = await asyncio.to_thread(
            doc_service._read_s3_object, aver.storage_bucket, aver.storage_key
        )
        if abytes.startswith(b"%PDF-"):
            appendix_pdfs.append(abytes)

    stem = Path(main_ver.original_filename or contract.contract_number or "agreement").stem
    filename = f"{stem}.pdf"

    if not stamp_bytes and not appendix_pdfs and canonical_pdf is not None:
        return canonical_pdf, filename, False

    pdf_bytes = await asyncio.to_thread(
        build_final_agreement_pdf,
        title=contract.title,
        contract_number=contract.contract_number,
        main_bytes=main_bytes,
        main_mime=main_mime,
        main_filename=main_ver.original_filename,
        main_extracted_text=main_ver.extracted_text or "",
        stamp_paper_bytes=stamp_bytes,
        appendix_pdfs=appendix_pdfs,
    )
    return pdf_bytes, filename, bool(stamp_bytes)
