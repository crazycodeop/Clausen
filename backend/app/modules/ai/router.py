from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import TenantContext
from app.core.exceptions import NotFoundError
from app.modules.ai import service as ai_service
from app.modules.ai.models import (
    AIConversation,
    AIMessage,
    AIPlaybook,
    AIPlaybookRule,
)
from app.modules.rbac.deps import require_permission

router = APIRouter(prefix="/ai", tags=["AI Intelligence & RAG"])


class AIConfigUpdate(BaseModel):
    llm_provider: str | None = None
    llm_credential_id: UUID | None = None
    default_chat_model: str | None = None
    default_extraction_model: str | None = None
    embedding_provider: str | None = None
    embedding_model: str | None = None
    monthly_token_budget: int | None = None


class AITaskVerifyRequest(BaseModel):
    verification_status: str = Field(pattern="^(verified|rejected)$")
    apply_fields: dict[str, Any] | None = None


class AIDraftRequest(BaseModel):
    prompt: str = Field(min_length=3, max_length=5000)
    contract_id: UUID | None = None


class AIConversationCreate(BaseModel):
    scope_type: str = Field(default="contract", pattern="^(contract|repository)$")
    contract_id: UUID | None = None
    title: str = Field(default="Contract Q&A", max_length=200)


class AIMessageCreate(BaseModel):
    content: str = Field(min_length=1, max_length=4000)
    version_id: UUID | None = None
    include_supporting_docs: bool = True


class PlaybookRuleInput(BaseModel):
    rule_title: str = Field(min_length=2, max_length=200)
    rule_category: str = Field(default="general", max_length=64)
    preferred_position: str = Field(min_length=2)
    fallback_position: str | None = None
    severity: str = Field(default="medium", pattern="^(low|medium|high|critical)$")


class PlaybookCreate(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    description: str | None = None
    category_id: UUID | None = None
    rules: list[PlaybookRuleInput] = Field(default_factory=list)


class RunPlaybookRequest(BaseModel):
    playbook_id: UUID


@router.get("/config")
async def get_config(
    ctx: TenantContext = Depends(require_permission("ai:assistant:use")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    cfg = await ai_service.get_or_create_ai_config(db, organization_id=ctx.organization_id)
    await db.commit()
    return {
        "llm_provider": cfg.llm_provider,
        "default_chat_model": cfg.default_chat_model,
        "default_extraction_model": cfg.default_extraction_model,
        "embedding_provider": cfg.embedding_provider,
        "embedding_model": cfg.embedding_model,
        "monthly_token_budget": cfg.monthly_token_budget,
        "tokens_used_current_month": cfg.tokens_used_current_month,
    }


@router.put("/config")
async def update_config(
    payload: AIConfigUpdate,
    ctx: TenantContext = Depends(require_permission("ai:config:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    cfg = await ai_service.get_or_create_ai_config(db, organization_id=ctx.organization_id)
    for field in (
        "llm_provider",
        "llm_credential_id",
        "default_chat_model",
        "default_extraction_model",
        "embedding_provider",
        "embedding_model",
        "monthly_token_budget",
    ):
        val = getattr(payload, field)
        if val is not None:
            setattr(cfg, field, val)
    await db.commit()
    return await get_config(ctx=ctx, db=db)


@router.post("/contracts/{contract_id}/extract")
async def extract_contract_metadata(
    contract_id: UUID,
    ctx: TenantContext = Depends(require_permission("ai:assistant:use")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await ai_service.run_contract_ai_task(
        db, ctx=ctx, contract_id=contract_id, task_type="extract_metadata"
    )


@router.post("/contracts/{contract_id}/analyze")
async def analyze_contract(
    contract_id: UUID,
    ctx: TenantContext = Depends(require_permission("ai:assistant:use")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await ai_service.run_contract_ai_task(
        db, ctx=ctx, contract_id=contract_id, task_type="summarize"
    )


@router.post("/tasks/{task_id}/verify")
async def verify_ai_task(
    task_id: UUID,
    payload: AITaskVerifyRequest,
    ctx: TenantContext = Depends(require_permission("ai:assistant:use")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await ai_service.verify_ai_task(
        db,
        ctx=ctx,
        task_id=task_id,
        verification_status=payload.verification_status,
        apply_fields=payload.apply_fields,
    )


@router.post("/draft")
async def draft_clause_or_contract(
    payload: AIDraftRequest,
    ctx: TenantContext = Depends(require_permission("ai:assistant:use")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    cfg = await ai_service.get_or_create_ai_config(db, organization_id=ctx.organization_id)
    ai_service._check_budget(cfg)
    adapter = await ai_service._resolve_org_llm(db, cfg)
    resp = await adapter.chat_completion(
        [
            {"role": "system", "content": "Draft clear, balanced commercial contract language."},
            {"role": "user", "content": payload.prompt},
        ],
        model=cfg.default_chat_model,
    )
    cfg.tokens_used_current_month += resp.input_tokens + resp.output_tokens
    await db.commit()
    return {
        "draft_text": resp.content,
        "model_used": resp.model_used,
        "provider_used": resp.provider_used,
    }


@router.get("/conversations")
async def list_conversations(
    contract_id: UUID | None = None,
    ctx: TenantContext = Depends(require_permission("ai:assistant:use")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    from app.modules.auth.models import User

    if contract_id:
        await ai_service._ensure_contract_ai_access(db, ctx=ctx, contract_id=contract_id)
    stmt = select(AIConversation).where(AIConversation.organization_id == ctx.organization_id)
    if contract_id:
        stmt = stmt.where(AIConversation.contract_id == contract_id)
    rows = (await db.execute(stmt.order_by(AIConversation.updated_at.desc()))).scalars().all()
    uids = {c.user_id for c in rows if c.user_id}
    names: dict[UUID, str] = {}
    if uids:
        urows = (await db.execute(select(User.id, User.full_name).where(User.id.in_(uids)))).all()
        names = {uid: name for uid, name in urows}
    return [
        {
            "id": str(c.id),
            "scope_type": c.scope_type,
            "contract_id": str(c.contract_id) if c.contract_id else None,
            "user_id": str(c.user_id) if c.user_id else None,
            "created_by_name": names.get(c.user_id, "Team Member"),
            "title": c.title,
            "created_at": c.created_at.isoformat(),
        }
        for c in rows
    ]


@router.post("/conversations", status_code=status.HTTP_201_CREATED)
async def create_conversation(
    payload: AIConversationCreate,
    ctx: TenantContext = Depends(require_permission("ai:assistant:use")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    if payload.contract_id:
        await ai_service._ensure_contract_ai_access(db, ctx=ctx, contract_id=payload.contract_id)
    conv = AIConversation(
        organization_id=ctx.organization_id,
        user_id=ctx.user_id,
        scope_type=payload.scope_type,
        contract_id=payload.contract_id,
        title=payload.title.strip(),
    )
    db.add(conv)
    await db.commit()
    return {
        "id": str(conv.id),
        "title": conv.title,
        "scope_type": conv.scope_type,
        "user_id": str(ctx.user_id),
        "created_by_name": ctx.user.full_name,
    }


@router.get("/conversations/{conversation_id}/messages")
async def list_messages(
    conversation_id: UUID,
    ctx: TenantContext = Depends(require_permission("ai:assistant:use")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    from app.modules.auth.models import User

    conv = (
        await db.execute(
            select(AIConversation).where(
                AIConversation.id == conversation_id,
                AIConversation.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not conv:
        raise NotFoundError("Conversation not found.")
    if conv.contract_id:
        await ai_service._ensure_contract_ai_access(db, ctx=ctx, contract_id=conv.contract_id)
    owner = await db.get(User, conv.user_id) if conv.user_id else None
    owner_name = owner.full_name if owner else "Team Member"
    rows = (
        (
            await db.execute(
                select(AIMessage)
                .where(
                    AIMessage.organization_id == ctx.organization_id,
                    AIMessage.conversation_id == conversation_id,
                )
                .order_by(AIMessage.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": str(m.id),
            "role": m.role,
            "author_name": owner_name if m.role == "user" else "Clausen AI",
            "author_user_id": str(conv.user_id) if m.role == "user" and conv.user_id else None,
            "content": m.content,
            "citations": m.citations,
            "model_used": m.model_used,
            "created_at": m.created_at.isoformat(),
        }
        for m in rows
    ]


@router.post("/conversations/{conversation_id}/messages", status_code=status.HTTP_201_CREATED)
async def post_message(
    conversation_id: UUID,
    payload: AIMessageCreate,
    ctx: TenantContext = Depends(require_permission("ai:assistant:use")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await ai_service.send_rag_message(
        db,
        ctx=ctx,
        conversation_id=conversation_id,
        question=payload.content,
        version_id=payload.version_id,
        include_supporting_docs=payload.include_supporting_docs,
    )


@router.get("/playbooks")
async def list_playbooks(
    ctx: TenantContext = Depends(require_permission("ai:assistant:use")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    pbs = (
        (
            await db.execute(
                select(AIPlaybook)
                .where(AIPlaybook.organization_id == ctx.organization_id)
                .order_by(AIPlaybook.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    out = []
    for pb in pbs:
        rules = (
            (
                await db.execute(
                    select(AIPlaybookRule)
                    .where(
                        AIPlaybookRule.organization_id == ctx.organization_id,
                        AIPlaybookRule.playbook_id == pb.id,
                    )
                    .order_by(AIPlaybookRule.sort_order.asc())
                )
            )
            .scalars()
            .all()
        )
        out.append(
            {
                "id": str(pb.id),
                "name": pb.name,
                "description": pb.description,
                "is_active": pb.is_active,
                "rules": [
                    {
                        "id": str(r.id),
                        "rule_title": r.rule_title,
                        "preferred_position": r.preferred_position,
                        "severity": r.severity,
                    }
                    for r in rules
                ],
            }
        )
    return out


@router.post("/playbooks", status_code=status.HTTP_201_CREATED)
async def create_playbook(
    payload: PlaybookCreate,
    ctx: TenantContext = Depends(require_permission("ai:config:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    pb = AIPlaybook(
        organization_id=ctx.organization_id,
        name=payload.name.strip(),
        description=payload.description,
        category_id=payload.category_id,
        created_by_user_id=ctx.user_id,
    )
    db.add(pb)
    await db.flush()
    for idx, r in enumerate(payload.rules, start=1):
        db.add(
            AIPlaybookRule(
                organization_id=ctx.organization_id,
                playbook_id=pb.id,
                rule_title=r.rule_title.strip(),
                rule_category=r.rule_category,
                preferred_position=r.preferred_position,
                fallback_position=r.fallback_position,
                severity=r.severity,
                sort_order=idx,
            )
        )
    await db.commit()
    return {"id": str(pb.id), "name": pb.name, "rules_count": len(payload.rules)}


@router.post("/contracts/{contract_id}/run-playbook")
async def run_playbook(
    contract_id: UUID,
    payload: RunPlaybookRequest,
    ctx: TenantContext = Depends(require_permission("ai:assistant:use")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await ai_service.run_playbook_on_contract(
        db, ctx=ctx, contract_id=contract_id, playbook_id=payload.playbook_id
    )
