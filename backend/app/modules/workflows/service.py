from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import TenantContext
from app.core.exceptions import AppError, AuthorizationError, NotFoundError
from app.modules.audit.service import record_audit_log
from app.modules.contracts.models import Contract
from app.modules.notifications.service import notify_user
from app.modules.workflows.engine import (
    create_approval_request_for_contract,
    run_workflow_from_node,
    validate_workflow_graph,
)
from app.modules.workflows.models import (
    ApprovalDecision,
    ApprovalRequest,
    Workflow,
    WorkflowEdge,
    WorkflowInstance,
    WorkflowNode,
    WorkflowStepExecution,
    WorkflowVersion,
)
from app.modules.workflows.schemas import (
    ApprovalDecisionInput,
    ApprovalDelegateInput,
    DraftGraphRequest,
    ManualApprovalCreateRequest,
    WorkflowCreateRequest,
    WorkflowUpdateRequest,
)


async def _serialize_workflow(db: AsyncSession, wf: Workflow) -> dict:
    versions = (
        (
            await db.execute(
                select(WorkflowVersion)
                .where(
                    WorkflowVersion.organization_id == wf.organization_id,
                    WorkflowVersion.workflow_id == wf.id,
                )
                .order_by(WorkflowVersion.version_number.desc())
            )
        )
        .scalars()
        .all()
    )
    latest = versions[0] if versions else None
    nodes, edges = [], []
    if latest:
        nodes = (
            (
                await db.execute(
                    select(WorkflowNode).where(
                        WorkflowNode.organization_id == wf.organization_id,
                        WorkflowNode.workflow_version_id == latest.id,
                    )
                )
            )
            .scalars()
            .all()
        )
        edges = (
            (
                await db.execute(
                    select(WorkflowEdge).where(
                        WorkflowEdge.organization_id == wf.organization_id,
                        WorkflowEdge.workflow_version_id == latest.id,
                    )
                )
            )
            .scalars()
            .all()
        )

    key_by_id = {n.id: n.node_key for n in nodes}
    return {
        "id": str(wf.id),
        "name": wf.name,
        "description": wf.description,
        "trigger_type": wf.trigger_type,
        "trigger_config": wf.trigger_config or {},
        "active_version_id": str(wf.active_version_id) if wf.active_version_id else None,
        "is_active": wf.is_active,
        "latest_version": {
            "id": str(latest.id),
            "version_number": latest.version_number,
            "is_published": latest.is_published,
            "nodes": [
                {
                    "id": str(n.id),
                    "node_key": n.node_key,
                    "node_type": n.node_type,
                    "label": n.label,
                    "position_x": n.position_x,
                    "position_y": n.position_y,
                    "config": n.config or {},
                }
                for n in nodes
            ],
            "edges": [
                {
                    "id": str(e.id),
                    "source_key": key_by_id.get(e.source_node_id, ""),
                    "target_key": key_by_id.get(e.target_node_id, ""),
                    "condition_branch": e.condition_branch,
                    "label": e.label,
                }
                for e in edges
            ],
        }
        if latest
        else None,
        "created_at": wf.created_at.isoformat(),
    }


async def list_workflows(db: AsyncSession, *, ctx: TenantContext) -> list[dict]:
    rows = (
        (
            await db.execute(
                select(Workflow)
                .where(Workflow.organization_id == ctx.organization_id)
                .order_by(Workflow.updated_at.desc())
            )
        )
        .scalars()
        .all()
    )
    return [await _serialize_workflow(db, w) for w in rows]


async def create_workflow(
    db: AsyncSession, *, ctx: TenantContext, payload: WorkflowCreateRequest
) -> dict:
    wf = Workflow(
        organization_id=ctx.organization_id,
        name=payload.name.strip(),
        description=payload.description,
        trigger_type=payload.trigger_type,
        trigger_config=payload.trigger_config,
        created_by_user_id=ctx.user_id,
    )
    db.add(wf)
    await db.flush()

    ver = WorkflowVersion(
        organization_id=ctx.organization_id,
        workflow_id=wf.id,
        version_number=1,
        is_published=False,
        created_by_user_id=ctx.user_id,
    )
    db.add(ver)
    await db.flush()

    trig = WorkflowNode(
        organization_id=ctx.organization_id,
        workflow_version_id=ver.id,
        node_key="start",
        node_type="trigger",
        label="Contract Trigger",
        position_x=100,
        position_y=120,
        config={"trigger_mode": payload.trigger_type},
    )
    end = WorkflowNode(
        organization_id=ctx.organization_id,
        workflow_version_id=ver.id,
        node_key="end",
        node_type="end",
        label="Completed",
        position_x=420,
        position_y=120,
        config={"outcome": "completed"},
    )
    db.add_all([trig, end])
    await db.flush()
    db.add(
        WorkflowEdge(
            organization_id=ctx.organization_id,
            workflow_version_id=ver.id,
            source_node_id=trig.id,
            target_node_id=end.id,
            condition_branch="default",
        )
    )
    await db.commit()
    return await _serialize_workflow(db, wf)


async def get_workflow(db: AsyncSession, *, ctx: TenantContext, workflow_id: UUID) -> dict:
    wf = (
        await db.execute(
            select(Workflow).where(
                Workflow.id == workflow_id,
                Workflow.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not wf:
        raise NotFoundError("Workflow not found.")
    return await _serialize_workflow(db, wf)


async def update_workflow(
    db: AsyncSession, *, ctx: TenantContext, workflow_id: UUID, payload: WorkflowUpdateRequest
) -> dict:
    wf = (
        await db.execute(
            select(Workflow).where(
                Workflow.id == workflow_id,
                Workflow.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not wf:
        raise NotFoundError("Workflow not found.")
    if payload.name is not None:
        wf.name = payload.name.strip()
    if payload.description is not None:
        wf.description = payload.description
    if payload.is_active is not None:
        wf.is_active = payload.is_active
    await db.commit()
    return await _serialize_workflow(db, wf)


async def save_draft_graph(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    workflow_id: UUID,
    payload: DraftGraphRequest,
) -> dict:
    wf = (
        await db.execute(
            select(Workflow).where(
                Workflow.id == workflow_id,
                Workflow.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not wf:
        raise NotFoundError("Workflow not found.")

    latest = (
        await db.execute(
            select(WorkflowVersion)
            .where(
                WorkflowVersion.organization_id == ctx.organization_id,
                WorkflowVersion.workflow_id == wf.id,
            )
            .order_by(WorkflowVersion.version_number.desc())
            .limit(1)
        )
    ).scalar_one_or_none()

    if not latest or latest.is_published:
        next_num = (latest.version_number + 1) if latest else 1
        draft = WorkflowVersion(
            organization_id=ctx.organization_id,
            workflow_id=wf.id,
            version_number=next_num,
            is_published=False,
            viewport_state=payload.viewport_state,
            created_by_user_id=ctx.user_id,
        )
        db.add(draft)
        await db.flush()
    else:
        draft = latest
        draft.viewport_state = payload.viewport_state
        await db.execute(
            delete(WorkflowEdge).where(
                WorkflowEdge.organization_id == ctx.organization_id,
                WorkflowEdge.workflow_version_id == draft.id,
            )
        )
        await db.execute(
            delete(WorkflowNode).where(
                WorkflowNode.organization_id == ctx.organization_id,
                WorkflowNode.workflow_version_id == draft.id,
            )
        )

    node_by_key: dict[str, WorkflowNode] = {}
    for n in payload.nodes:
        node = WorkflowNode(
            organization_id=ctx.organization_id,
            workflow_version_id=draft.id,
            node_key=n.node_key,
            node_type=n.node_type,
            label=n.label,
            position_x=n.position_x,
            position_y=n.position_y,
            config=n.config,
        )
        db.add(node)
        node_by_key[n.node_key] = node
    await db.flush()

    for e in payload.edges:
        src = node_by_key.get(e.source_key)
        tgt = node_by_key.get(e.target_key)
        if not src or not tgt:
            raise AppError("Workflow edge references unknown node key.", status_code=422)
        db.add(
            WorkflowEdge(
                organization_id=ctx.organization_id,
                workflow_version_id=draft.id,
                source_node_id=src.id,
                target_node_id=tgt.id,
                condition_branch=e.condition_branch,
                label=e.label,
            )
        )

    await db.commit()
    return await _serialize_workflow(db, wf)


async def publish_workflow(db: AsyncSession, *, ctx: TenantContext, workflow_id: UUID) -> dict:
    wf = (
        await db.execute(
            select(Workflow).where(
                Workflow.id == workflow_id,
                Workflow.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not wf:
        raise NotFoundError("Workflow not found.")

    latest = (
        await db.execute(
            select(WorkflowVersion)
            .where(
                WorkflowVersion.organization_id == ctx.organization_id,
                WorkflowVersion.workflow_id == wf.id,
            )
            .order_by(WorkflowVersion.version_number.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if not latest:
        raise AppError("No workflow version to publish.")

    nodes = (
        (
            await db.execute(
                select(WorkflowNode).where(
                    WorkflowNode.organization_id == ctx.organization_id,
                    WorkflowNode.workflow_version_id == latest.id,
                )
            )
        )
        .scalars()
        .all()
    )
    edges = (
        (
            await db.execute(
                select(WorkflowEdge).where(
                    WorkflowEdge.organization_id == ctx.organization_id,
                    WorkflowEdge.workflow_version_id == latest.id,
                )
            )
        )
        .scalars()
        .all()
    )

    validate_workflow_graph(nodes, edges)
    latest.is_published = True
    wf.active_version_id = latest.id
    wf.is_active = True
    await record_audit_log(
        db,
        action="workflow.published",
        resource_type="workflow",
        resource_id=wf.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        after_state={"version_number": latest.version_number},
    )
    await db.commit()
    return await _serialize_workflow(db, wf)


async def start_workflow_on_contract(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    contract_id: UUID,
    workflow_id: UUID,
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

    wf = (
        await db.execute(
            select(Workflow).where(
                Workflow.id == workflow_id,
                Workflow.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not wf or not wf.active_version_id:
        raise NotFoundError("Published workflow not found.")

    trigger = (
        await db.execute(
            select(WorkflowNode).where(
                WorkflowNode.organization_id == ctx.organization_id,
                WorkflowNode.workflow_version_id == wf.active_version_id,
                WorkflowNode.node_type == "trigger",
            )
        )
    ).scalar_one()

    inst = WorkflowInstance(
        organization_id=ctx.organization_id,
        workflow_id=wf.id,
        workflow_version_id=wf.active_version_id,
        contract_id=contract.id,
        status="running",
        started_by_user_id=ctx.user_id,
    )
    db.add(inst)
    await db.flush()

    await run_workflow_from_node(
        db, instance=inst, start_node_id=trigger.id, actor_user_id=ctx.user_id
    )
    await db.commit()
    return await get_workflow_instance(db, ctx=ctx, instance_id=inst.id)


async def get_workflow_instance(db: AsyncSession, *, ctx: TenantContext, instance_id: UUID) -> dict:
    inst = (
        await db.execute(
            select(WorkflowInstance).where(
                WorkflowInstance.id == instance_id,
                WorkflowInstance.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not inst:
        raise NotFoundError("Workflow instance not found.")
    steps = (
        (
            await db.execute(
                select(WorkflowStepExecution)
                .where(
                    WorkflowStepExecution.organization_id == ctx.organization_id,
                    WorkflowStepExecution.workflow_instance_id == inst.id,
                )
                .order_by(WorkflowStepExecution.started_at.asc())
            )
        )
        .scalars()
        .all()
    )
    return {
        "id": str(inst.id),
        "workflow_id": str(inst.workflow_id),
        "workflow_version_id": str(inst.workflow_version_id),
        "contract_id": str(inst.contract_id),
        "status": inst.status,
        "started_at": inst.started_at.isoformat(),
        "completed_at": inst.completed_at.isoformat() if inst.completed_at else None,
        "steps": [
            {
                "id": str(s.id),
                "workflow_node_id": str(s.workflow_node_id),
                "status": s.status,
                "input_data": s.input_data,
                "output_data": s.output_data,
            }
            for s in steps
        ],
    }


async def cancel_workflow_instance(
    db: AsyncSession, *, ctx: TenantContext, instance_id: UUID
) -> dict:
    inst = (
        await db.execute(
            select(WorkflowInstance).where(
                WorkflowInstance.id == instance_id,
                WorkflowInstance.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not inst:
        raise NotFoundError("Workflow instance not found.")
    inst.status = "cancelled"
    inst.completed_at = datetime.now(UTC)
    await db.commit()
    return await get_workflow_instance(db, ctx=ctx, instance_id=inst.id)


async def list_approvals_inbox(db: AsyncSession, *, ctx: TenantContext) -> list[dict]:
    rows = (
        await db.execute(
            select(ApprovalDecision, ApprovalRequest, Contract)
            .join(
                ApprovalRequest,
                (ApprovalRequest.id == ApprovalDecision.approval_request_id)
                & (ApprovalRequest.organization_id == ApprovalDecision.organization_id),
            )
            .join(
                Contract,
                (Contract.id == ApprovalRequest.contract_id)
                & (Contract.organization_id == ApprovalRequest.organization_id),
            )
            .where(
                ApprovalDecision.organization_id == ctx.organization_id,
                ApprovalDecision.approver_user_id == ctx.user_id,
            )
            .order_by(ApprovalRequest.created_at.desc())
        )
    ).all()

    return [
        {
            "decision_id": str(dec.id),
            "approval_request_id": str(req.id),
            "title": req.title,
            "approval_mode": req.approval_mode,
            "request_status": req.status,
            "my_decision": dec.decision,
            "sequence_order": dec.sequence_order,
            "contract_id": str(contract.id),
            "contract_number": contract.contract_number,
            "contract_title": contract.title,
            "due_at": req.due_at.isoformat() if req.due_at else None,
            "created_at": req.created_at.isoformat(),
        }
        for dec, req, contract in rows
    ]


async def create_manual_approval(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    contract_id: UUID,
    payload: ManualApprovalCreateRequest,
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

    req = await create_approval_request_for_contract(
        db,
        organization_id=ctx.organization_id,
        contract=contract,
        requested_by_user_id=ctx.user_id,
        title=payload.title,
        approval_mode=payload.approval_mode,
        approver_user_ids=payload.approver_user_ids,
        sla_hours=payload.sla_hours,
        escalate_to_user_id=payload.escalate_to_user_id,
    )
    await db.commit()
    return {
        "id": str(req.id),
        "contract_id": str(req.contract_id),
        "title": req.title,
        "approval_mode": req.approval_mode,
        "status": req.status,
    }


async def decide_approval(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    request_id: UUID,
    payload: ApprovalDecisionInput,
) -> dict:
    req = (
        await db.execute(
            select(ApprovalRequest).where(
                ApprovalRequest.id == request_id,
                ApprovalRequest.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not req:
        raise NotFoundError("Approval request not found.")
    if req.status != "pending":
        raise AppError("Approval request has already concluded.")

    decisions = (
        (
            await db.execute(
                select(ApprovalDecision)
                .where(
                    ApprovalDecision.organization_id == ctx.organization_id,
                    ApprovalDecision.approval_request_id == req.id,
                )
                .order_by(ApprovalDecision.sequence_order.asc())
            )
        )
        .scalars()
        .all()
    )

    mine = next(
        (d for d in decisions if d.approver_user_id == ctx.user_id and d.decision == "pending"),
        None,
    )
    if not mine:
        raise AuthorizationError("No pending approval decision assigned to you.")

    if req.approval_mode == "sequential":
        first_pending = next((d for d in decisions if d.decision == "pending"), None)
        if first_pending and first_pending.id != mine.id:
            raise AppError("Previous sequential approver must decide first.")

    now = datetime.now(UTC)
    mine.decision = payload.decision
    mine.comments = payload.comments
    mine.decided_at = now

    new_req_status: str | None = None
    if payload.decision in ("rejected", "revision_requested"):
        new_req_status = payload.decision
        for d in decisions:
            if d.decision == "pending":
                d.decision = "skipped"
    elif req.approval_mode in ("single", "parallel_any"):
        new_req_status = "approved"
        for d in decisions:
            if d.decision == "pending":
                d.decision = "skipped"
    else:
        # sequential or parallel_all
        remaining = [d for d in decisions if d.decision == "pending"]
        if not remaining:
            new_req_status = "approved"
        elif req.approval_mode == "sequential":
            next_approver = remaining[0]
            contract = await db.get(Contract, req.contract_id)
            if contract:
                await notify_user(
                    db,
                    organization_id=ctx.organization_id,
                    recipient_user_id=next_approver.approver_user_id,
                    event_type="approval_requested",
                    title=f"Your turn to approve: {contract.contract_number}",
                    body=f"{req.title} for '{contract.title}'.",
                    entity_type="contract",
                    entity_id=contract.id,
                )

    if new_req_status:
        req.status = new_req_status
        if req.workflow_instance_id and req.workflow_step_execution_id:
            inst = await db.get(WorkflowInstance, req.workflow_instance_id)
            step = await db.get(WorkflowStepExecution, req.workflow_step_execution_id)
            if inst and step and inst.status == "waiting_approval":
                step.status = new_req_status
                step.completed_at = now
                out_edges = (
                    (
                        await db.execute(
                            select(WorkflowEdge).where(
                                WorkflowEdge.organization_id == ctx.organization_id,
                                WorkflowEdge.workflow_version_id == inst.workflow_version_id,
                                WorkflowEdge.source_node_id == step.workflow_node_id,
                            )
                        )
                    )
                    .scalars()
                    .all()
                )
                matched_edge = next(
                    (e for e in out_edges if e.condition_branch == new_req_status), None
                )
                if matched_edge:
                    inst.status = "running"
                    await run_workflow_from_node(
                        db,
                        instance=inst,
                        start_node_id=matched_edge.target_node_id,
                        actor_user_id=ctx.user_id,
                    )
                else:
                    inst.status = "rejected" if new_req_status == "rejected" else "completed"
                    inst.completed_at = now

    await record_audit_log(
        db,
        action=f"approval.{payload.decision}",
        resource_type="approval_request",
        resource_id=req.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        after_state={"decision": payload.decision, "request_status": req.status},
    )
    await db.commit()
    return {"id": str(req.id), "status": req.status, "my_decision": mine.decision}


async def delegate_approval(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    request_id: UUID,
    payload: ApprovalDelegateInput,
) -> dict:
    req = (
        await db.execute(
            select(ApprovalRequest).where(
                ApprovalRequest.id == request_id,
                ApprovalRequest.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not req or req.status != "pending":
        raise NotFoundError("Pending approval request not found.")

    mine = (
        await db.execute(
            select(ApprovalDecision).where(
                ApprovalDecision.organization_id == ctx.organization_id,
                ApprovalDecision.approval_request_id == req.id,
                ApprovalDecision.approver_user_id == ctx.user_id,
                ApprovalDecision.decision == "pending",
            )
        )
    ).scalar_one_or_none()
    if not mine:
        raise AuthorizationError("No pending approval decision to delegate.")

    mine.delegated_from_user_id = mine.approver_user_id
    mine.approver_user_id = payload.delegate_to_user_id
    mine.comments = payload.comments

    await notify_user(
        db,
        organization_id=ctx.organization_id,
        recipient_user_id=payload.delegate_to_user_id,
        event_type="approval_delegated",
        title="Approval delegated to you",
        body=f"An approval for '{req.title}' was delegated to you.",
        entity_type="contract",
        entity_id=req.contract_id,
    )
    await db.commit()
    return {"id": str(req.id), "delegated_to": str(payload.delegate_to_user_id)}
