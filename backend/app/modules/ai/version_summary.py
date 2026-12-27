"""Version-specific AI summary generator with safe non-blocking fallback.

Each DocumentVersion stores its own immutable historical summary so newer
revisions never overwrite earlier version summaries.
"""

import re
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.ai.service import get_or_create_ai_config
from app.modules.documents.models import DocumentVersion

_DATE_RE = re.compile(
    r"\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|"
    r"(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},?\s+\d{4})\b",
    re.IGNORECASE,
)
_AMOUNT_RE = re.compile(
    r"(?:\$|USD|INR|EUR|GBP|Rs\.?)\s?\d[\d,]*(?:\.\d{1,2})?", re.IGNORECASE
)
_HEADING_RE = re.compile(r"^\s*(?:\d+(?:\.\d+)*\.?\s+)?([A-Z][A-Za-z0-9 &,/()-]{3,55})$")


def _build_extractive_summary(text: str, filename: str, version_number: int) -> str:
    cleaned = (text or "").strip()
    if not cleaned:
        return (
            f"Version {version_number} ({filename}) contains no extracted text yet. "
            "Upload a searchable PDF or DOCX to generate a detailed summary."
        )

    words = cleaned.split()
    lines = [ln.strip() for ln in cleaned.splitlines() if ln.strip()]

    headings: list[str] = []
    for ln in lines:
        if len(ln) <= 64 and not ln.endswith(".") and _HEADING_RE.match(ln) and ln not in headings:
            headings.append(ln)
        if len(headings) >= 6:
            break

    dates = list(dict.fromkeys(_DATE_RE.findall(cleaned)))[:4]
    amounts = list(dict.fromkeys(_AMOUNT_RE.findall(cleaned)))[:4]

    preview_lines = [ln for ln in lines if len(ln) > 35][:2]
    preview = " ".join(preview_lines)
    if len(preview) > 260:
        preview = preview[:257].rstrip() + "..."

    parts = [f"v{version_number} ({len(words):,} words)."]
    if preview:
        parts.append(preview)
    if headings:
        parts.append("Sections: " + ", ".join(headings[:5]) + ".")
    if dates:
        parts.append("Dates mentioned: " + ", ".join(dates) + ".")
    if amounts:
        parts.append("Values mentioned: " + ", ".join(amounts) + ".")
    return " ".join(parts)


async def generate_version_summary(
    db: AsyncSession,
    *,
    organization_id: UUID,
    version: DocumentVersion,
    force: bool = False,
) -> DocumentVersion:
    """Populate `version.ai_summary` safely without ever breaking document save."""
    if version.ai_summary and version.ai_summary_status == "completed" and not force:
        return version

    now = datetime.now(UTC)
    text = (version.extracted_text or "").strip()
    try:
        model_label = "extractive-local"
        summary: str | None = None

        # Use configured LLM only if explicitly available and document has content
        if text:
            try:
                cfg = await get_or_create_ai_config(db, organization_id=organization_id)
                if cfg.llm_credential_id:
                    from app.modules.ai.service import _resolve_org_llm

                    llm = await _resolve_org_llm(db, cfg)
                    resp = await llm.complete(
                        system_prompt=(
                            "Summarize this specific contract document version concisely "
                            "in 3 to 5 plain English sentences covering parties, key commercial "
                            "terms, dates, and major obligations."
                        ),
                        user_prompt=text[:10000],
                        model=cfg.default_chat_model,
                    )
                    if resp and resp.text and resp.text.strip():
                        summary = resp.text.strip()[:2500]
                        model_label = cfg.default_chat_model
            except Exception:
                summary = None

        if not summary:
            summary = _build_extractive_summary(
                text, version.original_filename, version.version_number
            )
            model_label = "extractive-local"

        version.ai_summary = summary
        version.ai_summary_status = "completed"
        version.ai_summary_generated_at = now
        version.ai_summary_model = model_label
    except Exception:
        version.ai_summary_status = "failed"
    await db.flush()
    return version
