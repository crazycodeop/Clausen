"""Layered duplicate & near-duplicate detector for Contract Templates.

Runs 100% locally on PostgreSQL + Python with zero external API costs:
1. Exact binary SHA-256 checksum match (uploaded DOCX files).
2. Exact normalized text hash match (re-saved DOCX or pasted editor text).
3. Content similarity via 5-word shingle Jaccard overlap (or SequenceMatcher
   for short templates under 25 words).
4. Template name similarity via PostgreSQL pg_trgm `similarity()`.
5. Placeholder schema overlap within the same contract category.

All queries are strictly scoped to `ctx.organization_id`.
"""

import hashlib
import re
from difflib import SequenceMatcher
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.contracts.models import ContractCategory
from app.modules.documents.models import DocumentVersion
from app.modules.templates.models import Template, TemplateVersion
from app.modules.templates.renderer import html_to_plain_text, tiptap_json_to_text
from app.modules.templates.schemas import TemplateDuplicateCandidate

_NON_WORD_RE = re.compile(r"[^a-z0-9\s]+")
_WHITESPACE_RE = re.compile(r"\s+")


def normalize_text(raw: str) -> str:
    """Lowercase, strip punctuation, and collapse whitespace for stable matching."""
    cleaned = _NON_WORD_RE.sub(" ", (raw or "").lower())
    return _WHITESPACE_RE.sub(" ", cleaned).strip()


def text_sha256(normalized: str) -> str | None:
    if not normalized:
        return None
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def _shingles(words: list[str], k: int = 5) -> set[tuple[str, ...]]:
    if len(words) < k:
        return set()
    return {tuple(words[i : i + k]) for i in range(len(words) - k + 1)}


def compute_content_similarity(norm_a: str, norm_b: str) -> float:
    """Compute similarity in [0.0, 1.0] between two normalized template texts."""
    if not norm_a or not norm_b:
        return 0.0
    if norm_a == norm_b:
        return 1.0

    words_a = norm_a.split()
    words_b = norm_b.split()
    if len(words_a) < 25 or len(words_b) < 25:
        return round(SequenceMatcher(None, norm_a[:4000], norm_b[:4000]).ratio(), 3)

    sa = _shingles(words_a, 5)
    sb = _shingles(words_b, 5)
    if not sa or not sb:
        return 0.0
    inter = len(sa & sb)
    union = len(sa | sb)
    return round(inter / union, 3) if union else 0.0


def _placeholder_overlap(keys_a: set[str], keys_b: set[str]) -> float:
    if len(keys_a) < 3 or len(keys_b) < 3:
        return 0.0
    inter = len(keys_a & keys_b)
    union = len(keys_a | keys_b)
    return round(inter / union, 3) if union else 0.0


def _register_candidate(
    candidates: dict[UUID, TemplateDuplicateCandidate],
    *,
    tmpl: Template,
    ver: TemplateVersion | None,
    cat_name: str | None,
    reason: str,
    score: float,
    is_exact_file: bool = False,
) -> None:
    existing = candidates.get(tmpl.id)
    if existing and existing.similarity_score >= score:
        return
    candidates[tmpl.id] = TemplateDuplicateCandidate(
        id=tmpl.id,
        name=tmpl.name,
        category_name=cat_name,
        template_format=tmpl.template_format,
        version_number=ver.version_number if ver else 1,
        match_reason=reason,
        similarity_score=round(float(score), 3),
        is_exact_file=is_exact_file,
    )


async def find_duplicate_templates(
    db: AsyncSession,
    *,
    organization_id: UUID,
    name: str,
    category_id: UUID | None = None,
    plain_text: str = "",
    file_sha256: str | None = None,
    placeholder_keys: list[str] | None = None,
    exclude_template_id: UUID | None = None,
) -> list[TemplateDuplicateCandidate]:
    """Return top matching active templates within the same organization."""
    stmt = (
        select(Template, TemplateVersion, ContractCategory.name)
        .outerjoin(TemplateVersion, TemplateVersion.id == Template.current_version_id)
        .outerjoin(ContractCategory, ContractCategory.id == Template.category_id)
        .where(
            Template.organization_id == organization_id,
            Template.archived_at.is_(None),
            Template.is_active.is_(True),
        )
    )
    if exclude_template_id:
        stmt = stmt.where(Template.id != exclude_template_id)

    rows = (await db.execute(stmt)).all()
    if not rows:
        return []

    # Preload SHA-256 checksums for referenced template_source document versions
    doc_ver_ids = [
        ver.docx_document_version_id for _, ver, _ in rows if ver and ver.docx_document_version_id
    ]
    sha_by_doc_ver: dict[UUID, str] = {}
    if file_sha256 and doc_ver_ids:
        sha_rows = (
            await db.execute(
                select(DocumentVersion.id, DocumentVersion.sha256_checksum).where(
                    DocumentVersion.organization_id == organization_id,
                    DocumentVersion.id.in_(doc_ver_ids),
                )
            )
        ).all()
        sha_by_doc_ver = {did: sha for did, sha in sha_rows}

    # Query pg_trgm name similarities once when name is provided
    trgm_scores: dict[UUID, float] = {}
    clean_name = (name or "").strip()
    if len(clean_name) >= 2:
        sim_expr = func.similarity(Template.name, clean_name)
        sim_stmt = select(Template.id, sim_expr.label("sim")).where(
            Template.organization_id == organization_id,
            Template.archived_at.is_(None),
            Template.is_active.is_(True),
            sim_expr >= 0.55,
        )
        if exclude_template_id:
            sim_stmt = sim_stmt.where(Template.id != exclude_template_id)
        try:
            for tid, sim in (await db.execute(sim_stmt)).all():
                trgm_scores[tid] = float(sim)
        except Exception:
            # Fallback handled below via SequenceMatcher
            trgm_scores = {}

    norm_input = normalize_text(plain_text)
    input_hash = text_sha256(norm_input)
    input_keys = set(placeholder_keys or [])
    candidates: dict[UUID, TemplateDuplicateCandidate] = {}

    for tmpl, ver, cat_name in rows:
        # 1. Exact binary DOCX SHA-256 match
        if (
            file_sha256
            and ver
            and ver.docx_document_version_id
            and sha_by_doc_ver.get(ver.docx_document_version_id) == file_sha256
        ):
            _register_candidate(
                candidates,
                tmpl=tmpl,
                ver=ver,
                cat_name=cat_name,
                reason="Identical DOCX file already exists",
                score=1.0,
                is_exact_file=True,
            )
            continue

        # 2 & 3. Normalized text exact hash or shingle content similarity
        existing_raw = ""
        if ver:
            existing_raw = tiptap_json_to_text(ver.content_json) or html_to_plain_text(
                ver.content_html
            )
        norm_existing = normalize_text(existing_raw)
        if input_hash and norm_existing:
            existing_hash = text_sha256(norm_existing)
            if input_hash == existing_hash:
                _register_candidate(
                    candidates,
                    tmpl=tmpl,
                    ver=ver,
                    cat_name=cat_name,
                    reason="Identical template content",
                    score=1.0,
                )
                continue
            csim = compute_content_similarity(norm_input, norm_existing)
            if csim >= 0.70:
                _register_candidate(
                    candidates,
                    tmpl=tmpl,
                    ver=ver,
                    cat_name=cat_name,
                    reason=f"{round(csim * 100)}% similar content",
                    score=csim,
                )

        # 4. Template name similarity (pg_trgm or SequenceMatcher fallback)
        name_score = trgm_scores.get(tmpl.id, 0.0)
        if name_score == 0.0 and len(clean_name) >= 2:
            ratio = SequenceMatcher(None, clean_name.lower(), tmpl.name.lower()).ratio()
            if ratio >= 0.72:
                name_score = ratio
        if name_score >= 0.55:
            _register_candidate(
                candidates,
                tmpl=tmpl,
                ver=ver,
                cat_name=cat_name,
                reason=(
                    "Same template name"
                    if clean_name.lower() == tmpl.name.lower()
                    else f"Similar name ({round(name_score * 100)}% match)"
                ),
                score=name_score
                if clean_name.lower() != tmpl.name.lower()
                else max(name_score, 0.9),
            )

        # 5. Placeholder overlap inside the same category
        if category_id and tmpl.category_id == category_id and ver and input_keys:
            existing_keys = {
                str(spec.get("key")) for spec in (ver.variables_schema or []) if spec.get("key")
            }
            p_sim = _placeholder_overlap(input_keys, existing_keys)
            if p_sim >= 0.85:
                _register_candidate(
                    candidates,
                    tmpl=tmpl,
                    ver=ver,
                    cat_name=cat_name,
                    reason=f"{round(p_sim * 100)}% matching placeholders in same category",
                    score=round(p_sim * 0.8, 3),
                )

    ranked = sorted(candidates.values(), key=lambda c: c.similarity_score, reverse=True)
    return ranked[:5]
