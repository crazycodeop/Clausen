import json
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.deps import TenantContext
from app.core.exceptions import AppError, NotFoundError
from app.integrations.ai_providers import (
    LLMProviderAdapter,
    deterministic_768_embedding,
    get_llm_adapter,
)
from app.modules.ai.chunker import chunk_document_text
from app.modules.ai.models import (
    AIConfiguration,
    AIConversation,
    AIMessage,
    AIPlaybook,
    AIPlaybookRule,
    AIPlaybookRun,
    AITask,
    DocumentChunk,
    DocumentEmbedding,
)
from app.modules.audit.service import record_audit_log
from app.modules.contracts.models import Contract
from app.modules.documents.models import Document, DocumentVersion
from app.modules.integrations.models import IntegrationCredential
from app.modules.integrations.router import decrypt_credential_payload


async def get_or_create_ai_config(db: AsyncSession, *, organization_id: UUID) -> AIConfiguration:
    cfg = (
        await db.execute(
            select(AIConfiguration).where(AIConfiguration.organization_id == organization_id)
        )
    ).scalar_one_or_none()
    if not cfg:
        cfg = AIConfiguration(
            organization_id=organization_id,
            llm_provider=settings.ai_default_llm_provider,
            default_chat_model=settings.ai_default_chat_model,
            default_extraction_model=settings.ai_default_extraction_model,
            embedding_provider=settings.ai_default_embedding_provider,
            embedding_model=settings.ai_default_embedding_model,
        )
        db.add(cfg)
        await db.flush()
    return cfg


async def _resolve_org_llm(db: AsyncSession, cfg: AIConfiguration) -> LLMProviderAdapter:
    api_key: str | None = None
    base_url: str | None = None
    if cfg.llm_credential_id:
        cred = await db.get(IntegrationCredential, cfg.llm_credential_id)
        if cred and cred.organization_id == cfg.organization_id and cred.status != "revoked":
            payload = decrypt_credential_payload(cred)
            api_key = payload.get("api_key")
            base_url = (cred.config_metadata or {}).get("base_url")
    return get_llm_adapter(cfg.llm_provider, api_key=api_key, base_url=base_url)


def _check_budget(cfg: AIConfiguration) -> None:
    if (
        cfg.monthly_token_budget is not None
        and cfg.tokens_used_current_month >= cfg.monthly_token_budget
    ):
        raise AppError(
            "Organization monthly AI token budget reached.",
            code="AI_RATE_LIMIT_BUDGET",
            status_code=429,
        )


async def index_contract_documents_for_rag(
    db: AsyncSession, *, organization_id: UUID, contract_id: UUID
) -> int:
    """Index extracted text of all uploaded contract document versions into chunks & embeddings."""
    docs = (
        (
            await db.execute(
                select(Document).where(
                    Document.organization_id == organization_id,
                    Document.contract_id == contract_id,
                    Document.deleted_at.is_(None),
                    Document.current_version_id.is_not(None),
                )
            )
        )
        .scalars()
        .all()
    )

    indexed = 0
    for doc in docs:
        ver = await db.get(DocumentVersion, doc.current_version_id)
        if not ver or not ver.extracted_text:
            continue

        existing = (
            await db.execute(
                select(func.count()).where(
                    DocumentChunk.organization_id == organization_id,
                    DocumentChunk.document_version_id == ver.id,
                )
            )
        ).scalar_one()
        if existing > 0:
            continue

        chunks = chunk_document_text(ver.extracted_text)
        for ch in chunks:
            chunk_row = DocumentChunk(
                organization_id=organization_id,
                document_id=doc.id,
                document_version_id=ver.id,
                contract_id=contract_id,
                chunk_index=ch.chunk_index,
                page_number=ch.page_number,
                section_heading=ch.section_heading,
                content=ch.content,
                token_count=ch.token_count,
            )
            db.add(chunk_row)
            await db.flush()
            await db.execute(
                update(DocumentChunk)
                .where(DocumentChunk.id == chunk_row.id)
                .values(search_vector=func.to_tsvector("english", ch.content))
            )
            db.add(
                DocumentEmbedding(
                    organization_id=organization_id,
                    chunk_id=chunk_row.id,
                    embedding_provider="local_projection",
                    embedding_model="deterministic-768",
                    dimensions=768,
                    embedding=deterministic_768_embedding(ch.content),
                )
            )
            indexed += 1
    await db.flush()
    return indexed


async def hybrid_rag_search(
    db: AsyncSession,
    *,
    organization_id: UUID,
    query: str,
    contract_id: UUID | None = None,
    top_k: int = 6,
) -> list[dict[str, Any]]:
    """Hybrid pgvector HNSW + tsvector RRF search strictly isolated by organization_id."""
    if contract_id:
        await index_contract_documents_for_rag(
            db, organization_id=organization_id, contract_id=contract_id
        )

    # Enable iterative HNSW scan so tenant filtering never starves top-K results
    await db.execute(text("SET LOCAL hnsw.iterative_scan = strict_order"))

    q_vec = deterministic_768_embedding(query)
    vec_stmt = (
        select(
            DocumentChunk,
            DocumentEmbedding.embedding.cosine_distance(q_vec).label("dist"),
        )
        .join(
            DocumentEmbedding,
            (DocumentEmbedding.chunk_id == DocumentChunk.id)
            & (DocumentEmbedding.organization_id == DocumentChunk.organization_id),
        )
        .where(DocumentChunk.organization_id == organization_id)
    )
    if contract_id:
        vec_stmt = vec_stmt.where(DocumentChunk.contract_id == contract_id)
    vec_rows = (await db.execute(vec_stmt.order_by(text("dist ASC")).limit(20))).all()

    lex_stmt = select(DocumentChunk).where(
        DocumentChunk.organization_id == organization_id,
        DocumentChunk.search_vector.op("@@")(func.plainto_tsquery("english", query)),
    )
    if contract_id:
        lex_stmt = lex_stmt.where(DocumentChunk.contract_id == contract_id)
    lex_rows = (await db.execute(lex_stmt.limit(20))).scalars().all()

    scores: dict[UUID, float] = {}
    chunks_by_id: dict[UUID, DocumentChunk] = {}

    for rank, (chunk, _) in enumerate(vec_rows, start=1):
        chunks_by_id[chunk.id] = chunk
        scores[chunk.id] = scores.get(chunk.id, 0.0) + 1.0 / (60 + rank)

    for rank, chunk in enumerate(lex_rows, start=1):
        chunks_by_id[chunk.id] = chunk
        scores[chunk.id] = scores.get(chunk.id, 0.0) + 1.0 / (60 + rank)

    if not scores and contract_id:
        # Fallback to first chunks of contract if query had no lexical/vector match
        fallback = (
            (
                await db.execute(
                    select(DocumentChunk)
                    .where(
                        DocumentChunk.organization_id == organization_id,
                        DocumentChunk.contract_id == contract_id,
                    )
                    .order_by(DocumentChunk.chunk_index.asc())
                    .limit(top_k)
                )
            )
            .scalars()
            .all()
        )
        return [
            {
                "document_id": str(c.document_id),
                "version_id": str(c.document_version_id),
                "chunk_id": str(c.id),
                "page_number": c.page_number or 1,
                "section_heading": c.section_heading,
                "snippet": c.content[:240],
                "content": c.content,
            }
            for c in fallback
        ]

    ranked_ids = sorted(scores.keys(), key=lambda cid: scores[cid], reverse=True)[:top_k]
    return [
        {
            "document_id": str(chunks_by_id[cid].document_id),
            "version_id": str(chunks_by_id[cid].document_version_id),
            "chunk_id": str(cid),
            "page_number": chunks_by_id[cid].page_number or 1,
            "section_heading": chunks_by_id[cid].section_heading,
            "snippet": chunks_by_id[cid].content[:240],
            "content": chunks_by_id[cid].content,
        }
        for cid in ranked_ids
    ]


async def _gather_contract_text(
    db: AsyncSession, *, organization_id: UUID, contract: Contract
) -> str:
    docs = (
        (
            await db.execute(
                select(DocumentVersion.extracted_text)
                .join(
                    Document,
                    (Document.current_version_id == DocumentVersion.id)
                    & (Document.organization_id == DocumentVersion.organization_id),
                )
                .where(
                    Document.organization_id == organization_id,
                    Document.contract_id == contract.id,
                    Document.deleted_at.is_(None),
                )
            )
        )
        .scalars()
        .all()
    )
    doc_texts = "\n\n".join(t for t in docs if t)
    return (
        f"Title: {contract.title}\nDescription: {contract.description or ''}\n\n{doc_texts}".strip()
    )


async def run_contract_ai_task(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    contract_id: UUID,
    task_type: str,
) -> dict:
    contract = (
        await db.execute(
            select(Contract).where(
                Contract.id == contract_id,
                Contract.organization_id == ctx.organization_id,
                Contract.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if not contract:
        raise NotFoundError("Contract not found.")

    cfg = await get_or_create_ai_config(db, organization_id=ctx.organization_id)
    _check_budget(cfg)
    adapter = await _resolve_org_llm(db, cfg)
    corpus = await _gather_contract_text(db, organization_id=ctx.organization_id, contract=contract)

    model = (
        cfg.default_extraction_model if task_type == "extract_metadata" else cfg.default_chat_model
    )
    prompt_text = (
        f"Perform {task_type} on this contract and return strict JSON.\n\n{corpus[:12000]}"
    )
    resp = await adapter.chat_completion(
        [
            {
                "role": "system",
                "content": "You are a precision legal contract analyst returning JSON.",
            },
            {"role": "user", "content": prompt_text},
        ],
        model=model,
        response_json=True,
    )
    try:
        parsed = json.loads(resp.content)
    except Exception:
        parsed = {"raw_output": resp.content}

    task = AITask(
        organization_id=ctx.organization_id,
        contract_id=contract.id,
        task_type=task_type,
        provider_used=resp.provider_used,
        model_used=resp.model_used,
        prompt_version=1,
        status="completed",
        input_tokens=resp.input_tokens,
        output_tokens=resp.output_tokens,
        result_payload=parsed,
        verification_status="unreviewed",
        created_by_user_id=ctx.user_id,
        completed_at=datetime.now(UTC),
    )
    db.add(task)
    cfg.tokens_used_current_month += resp.input_tokens + resp.output_tokens
    await db.commit()
    return {
        "id": str(task.id),
        "contract_id": str(contract.id),
        "task_type": task.task_type,
        "provider_used": task.provider_used,
        "model_used": task.model_used,
        "verification_status": task.verification_status,
        "result_payload": task.result_payload,
        "input_tokens": task.input_tokens,
        "output_tokens": task.output_tokens,
    }


async def verify_ai_task(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    task_id: UUID,
    verification_status: str,
    apply_fields: dict[str, Any] | None = None,
) -> dict:
    """Human-in-the-loop review: verify/reject AI output and optionally apply to contract."""
    task = (
        await db.execute(
            select(AITask).where(
                AITask.id == task_id,
                AITask.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not task:
        raise NotFoundError("AI task not found.")

    task.verification_status = verification_status
    task.verified_by_user_id = ctx.user_id
    task.verified_at = datetime.now(UTC)

    if verification_status == "verified" and apply_fields and task.contract_id:
        contract = await db.get(Contract, task.contract_id)
        if contract and contract.organization_id == ctx.organization_id:
            for field in ("title", "governing_law", "auto_renew", "contract_value", "currency"):
                if field in apply_fields and apply_fields[field] is not None:
                    setattr(contract, field, apply_fields[field])

    await record_audit_log(
        db,
        action="ai.task.verified",
        resource_type="ai_task",
        resource_id=task.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        after_state={"verification_status": verification_status},
    )
    await db.commit()
    return {
        "id": str(task.id),
        "verification_status": task.verification_status,
        "verified_at": task.verified_at.isoformat() if task.verified_at else None,
    }


async def send_rag_message(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    conversation_id: UUID,
    question: str,
) -> dict:
    conv = (
        await db.execute(
            select(AIConversation).where(
                AIConversation.id == conversation_id,
                AIConversation.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not conv:
        raise NotFoundError("AI conversation not found.")

    cfg = await get_or_create_ai_config(db, organization_id=ctx.organization_id)
    _check_budget(cfg)

    user_msg = AIMessage(
        organization_id=ctx.organization_id,
        conversation_id=conv.id,
        role="user",
        content=question.strip(),
    )
    db.add(user_msg)
    await db.flush()

    chunks = await hybrid_rag_search(
        db,
        organization_id=ctx.organization_id,
        query=question,
        contract_id=conv.contract_id,
        top_k=6,
    )
    context_block = "\n\n".join(
        f"[Doc {c['document_id'][:8]} | Page {c['page_number']}] {c['content']}" for c in chunks
    )

    adapter = await _resolve_org_llm(db, cfg)
    resp = await adapter.chat_completion(
        [
            {
                "role": "system",
                "content": (
                    "Answer the user question strictly using the provided contract excerpts "
                    "and cite page numbers."
                ),
            },
            {
                "role": "user",
                "content": f"Question: {question}\n\nExcerpts:\n{context_block}",
            },
        ],
        model=cfg.default_chat_model,
    )

    citations = [
        {
            "document_id": c["document_id"],
            "version_id": c["version_id"],
            "chunk_id": c["chunk_id"],
            "page_number": c["page_number"],
            "snippet": c["snippet"],
        }
        for c in chunks
    ]
    assistant_msg = AIMessage(
        organization_id=ctx.organization_id,
        conversation_id=conv.id,
        role="assistant",
        content=resp.content,
        citations=citations,
        model_used=resp.model_used,
        tokens_used=resp.input_tokens + resp.output_tokens,
    )
    db.add(assistant_msg)
    cfg.tokens_used_current_month += resp.input_tokens + resp.output_tokens
    await db.commit()
    return {
        "id": str(assistant_msg.id),
        "role": "assistant",
        "content": assistant_msg.content,
        "citations": citations,
        "model_used": assistant_msg.model_used,
        "tokens_used": assistant_msg.tokens_used,
    }


async def run_playbook_on_contract(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    contract_id: UUID,
    playbook_id: UUID,
) -> dict:
    contract = (
        await db.execute(
            select(Contract).where(
                Contract.id == contract_id,
                Contract.organization_id == ctx.organization_id,
                Contract.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if not contract:
        raise NotFoundError("Contract not found.")

    playbook = (
        await db.execute(
            select(AIPlaybook).where(
                AIPlaybook.id == playbook_id,
                AIPlaybook.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not playbook:
        raise NotFoundError("Playbook not found.")

    rules = (
        (
            await db.execute(
                select(AIPlaybookRule)
                .where(
                    AIPlaybookRule.organization_id == ctx.organization_id,
                    AIPlaybookRule.playbook_id == playbook.id,
                    AIPlaybookRule.is_active.is_(True),
                )
                .order_by(AIPlaybookRule.sort_order.asc())
            )
        )
        .scalars()
        .all()
    )

    corpus = await _gather_contract_text(db, organization_id=ctx.organization_id, contract=contract)
    corpus_lower = corpus.lower()

    findings: list[dict[str, Any]] = []
    pass_count = 0
    for rule in rules:
        keywords = [w.lower() for w in rule.preferred_position.split() if len(w) > 4][:4]
        matched = any(k in corpus_lower for k in keywords) if keywords else False
        status_val = "pass" if matched else "warn"
        if status_val == "pass":
            pass_count += 1
        findings.append(
            {
                "rule_id": str(rule.id),
                "rule_title": rule.rule_title,
                "severity": rule.severity,
                "status": status_val,
                "preferred_position": rule.preferred_position,
                "suggested_rewrite": None
                if matched
                else rule.fallback_position or rule.preferred_position,
            }
        )

    score = round((pass_count / len(rules)) * 100.0, 1) if rules else 100.0
    run = AIPlaybookRun(
        organization_id=ctx.organization_id,
        playbook_id=playbook.id,
        contract_id=contract.id,
        overall_score=score,
        findings=findings,
        created_by_user_id=ctx.user_id,
    )
    db.add(run)
    await db.commit()
    return {
        "id": str(run.id),
        "playbook_id": str(playbook.id),
        "contract_id": str(contract.id),
        "overall_score": run.overall_score,
        "findings": findings,
    }
