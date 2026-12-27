from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import TenantContext
from app.modules.rbac.deps import require_permission
from app.modules.workflows import service as wf_service
from app.modules.workflows.schemas import (
    ApprovalDecisionInput,
    ApprovalDelegateInput,
    DraftGraphRequest,
    ManualApprovalCreateRequest,
    WorkflowCreateRequest,
    WorkflowUpdateRequest,
)

router = APIRouter(tags=["Workflows & Approvals"])


@router.get("/workflows")
async def list_workflows(
    ctx: TenantContext = Depends(require_permission("workflows:workflow:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    return await wf_service.list_workflows(db, ctx=ctx)


@router.post("/workflows", status_code=status.HTTP_201_CREATED)
async def create_workflow(
    payload: WorkflowCreateRequest,
    ctx: TenantContext = Depends(require_permission("workflows:workflow:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await wf_service.create_workflow(db, ctx=ctx, payload=payload)


@router.get("/workflows/{workflow_id}")
async def get_workflow(
    workflow_id: UUID,
    ctx: TenantContext = Depends(require_permission("workflows:workflow:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await wf_service.get_workflow(db, ctx=ctx, workflow_id=workflow_id)


@router.patch("/workflows/{workflow_id}")
async def update_workflow(
    workflow_id: UUID,
    payload: WorkflowUpdateRequest,
    ctx: TenantContext = Depends(require_permission("workflows:workflow:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await wf_service.update_workflow(db, ctx=ctx, workflow_id=workflow_id, payload=payload)


@router.put("/workflows/{workflow_id}/draft-graph")
async def save_draft_graph(
    workflow_id: UUID,
    payload: DraftGraphRequest,
    ctx: TenantContext = Depends(require_permission("workflows:workflow:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await wf_service.save_draft_graph(db, ctx=ctx, workflow_id=workflow_id, payload=payload)


@router.post("/workflows/{workflow_id}/publish")
async def publish_workflow(
    workflow_id: UUID,
    ctx: TenantContext = Depends(require_permission("workflows:workflow:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await wf_service.publish_workflow(db, ctx=ctx, workflow_id=workflow_id)


@router.post("/contracts/{contract_id}/workflows/start", status_code=status.HTTP_201_CREATED)
async def start_workflow_on_contract(
    contract_id: UUID,
    workflow_id: UUID,
    ctx: TenantContext = Depends(require_permission("workflows:workflow:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await wf_service.start_workflow_on_contract(
        db, ctx=ctx, contract_id=contract_id, workflow_id=workflow_id
    )


@router.get("/workflow-instances/{instance_id}")
async def get_workflow_instance(
    instance_id: UUID,
    ctx: TenantContext = Depends(require_permission("workflows:workflow:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await wf_service.get_workflow_instance(db, ctx=ctx, instance_id=instance_id)


@router.post("/workflow-instances/{instance_id}/cancel")
async def cancel_workflow_instance(
    instance_id: UUID,
    ctx: TenantContext = Depends(require_permission("workflows:workflow:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await wf_service.cancel_workflow_instance(db, ctx=ctx, instance_id=instance_id)


@router.get("/todo")
async def get_todo_queue(
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await wf_service.get_todo_queue(db, ctx=ctx)


@router.get("/approvals/inbox")
async def get_approvals_inbox(
    ctx: TenantContext = Depends(require_permission("workflows:approval:decide")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    return await wf_service.list_approvals_inbox(db, ctx=ctx)


@router.get("/contracts/{contract_id}/approvals")
async def list_contract_approvals(
    contract_id: UUID,
    ctx: TenantContext = Depends(require_permission("contracts:contract:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    return await wf_service.list_contract_approvals(db, ctx=ctx, contract_id=contract_id)


@router.post("/contracts/{contract_id}/approvals", status_code=status.HTTP_201_CREATED)
async def create_manual_approval(
    contract_id: UUID,
    payload: ManualApprovalCreateRequest,
    ctx: TenantContext = Depends(require_permission("contracts:contract:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await wf_service.create_manual_approval(
        db, ctx=ctx, contract_id=contract_id, payload=payload
    )


@router.post("/approvals/{request_id}/decide")
async def decide_approval(
    request_id: UUID,
    payload: ApprovalDecisionInput,
    ctx: TenantContext = Depends(require_permission("workflows:approval:decide")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await wf_service.decide_approval(db, ctx=ctx, request_id=request_id, payload=payload)


@router.post("/approvals/{request_id}/delegate")
async def delegate_approval(
    request_id: UUID,
    payload: ApprovalDelegateInput,
    ctx: TenantContext = Depends(require_permission("workflows:approval:decide")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await wf_service.delegate_approval(db, ctx=ctx, request_id=request_id, payload=payload)


@router.post("/approvals/{request_id}/renotify")
async def renotify_approval(
    request_id: UUID,
    ctx: TenantContext = Depends(require_permission("contracts:contract:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await wf_service.renotify_approval(db, ctx=ctx, request_id=request_id)
