from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import TenantContext
from app.core.exceptions import AppError, AuthorizationError, NotFoundError
from app.modules.audit.service import record_audit_log
from app.modules.auth.models import User
from app.modules.contracts.models import Contract
from app.modules.notifications.service import notify_user
from app.modules.organizations.models import OrganizationMembership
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


async def _get_member_job_titles(
    db: AsyncSession, organization_id: UUID, user_ids: set[UUID]
) -> dict[UUID, str | None]:
    if not user_ids:
        return {}
    rows = (
        await db.execute(
            select(OrganizationMembership.user_id, OrganizationMembership.job_title).where(
                OrganizationMembership.organization_id == organization_id,
                OrganizationMembership.user_id.in_(user_ids),
            )
        )
    ).all()
    return {uid: title for uid, title in rows}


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

    req_ids = [req.id for _, req, _ in rows]
    requester_ids = {req.requested_by_user_id for _, req, _ in rows if req.requested_by_user_id}
    users_by_id: dict[UUID, User] = {}
    if requester_ids:
        u_rows = (await db.execute(select(User).where(User.id.in_(requester_ids)))).scalars().all()
        users_by_id = {u.id: u for u in u_rows}

    first_pending_by_req: dict[UUID, UUID] = {}
    if req_ids:
        all_decs = (
            (
                await db.execute(
                    select(ApprovalDecision)
                    .where(
                        ApprovalDecision.organization_id == ctx.organization_id,
                        ApprovalDecision.approval_request_id.in_(req_ids),
                        ApprovalDecision.decision == "pending",
                    )
                    .order_by(ApprovalDecision.sequence_order.asc())
                )
            )
            .scalars()
            .all()
        )
        for d in all_decs:
            first_pending_by_req.setdefault(d.approval_request_id, d.id)

    out = []
    for dec, req, contract in rows:
        requester = users_by_id.get(req.requested_by_user_id) if req.requested_by_user_id else None
        is_my_turn = (
            req.status == "pending"
            and dec.decision == "pending"
            and (req.approval_mode != "sequential" or first_pending_by_req.get(req.id) == dec.id)
        )
        out.append(
            {
                "decision_id": str(dec.id),
                "approval_request_id": str(req.id),
                "title": req.title,
                "review_type": req.review_type or "approval",
                "document_version_id": str(req.document_version_id)
                if req.document_version_id
                else None,
                "approval_stage": req.approval_stage,
                "lock_editing": bool(req.lock_editing),
                "approval_mode": req.approval_mode,
                "request_status": req.status,
                "my_decision": dec.decision,
                "comments": dec.comments,
                "decided_at": dec.decided_at.isoformat() if dec.decided_at else None,
                "is_my_turn": is_my_turn,
                "sequence_order": dec.sequence_order,
                "requested_by_name": requester.full_name if requester else None,
                "contract_id": str(contract.id),
                "contract_number": contract.contract_number,
                "contract_title": contract.title,
                "contract_value": float(contract.contract_value)
                if contract.contract_value is not None
                else None,
                "currency": contract.currency,
                "due_at": req.due_at.isoformat() if req.due_at else None,
                "created_at": req.created_at.isoformat(),
            }
        )
    return out


async def list_contract_approvals(
    db: AsyncSession, *, ctx: TenantContext, contract_id: UUID
) -> list[dict]:
    """Return every approval round for a contract with reviewer designations and remarks."""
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

    reqs = (
        (
            await db.execute(
                select(ApprovalRequest)
                .where(
                    ApprovalRequest.organization_id == ctx.organization_id,
                    ApprovalRequest.contract_id == contract_id,
                )
                .order_by(ApprovalRequest.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    if not reqs:
        return []

    req_ids = [r.id for r in reqs]
    decisions = (
        (
            await db.execute(
                select(ApprovalDecision)
                .where(
                    ApprovalDecision.organization_id == ctx.organization_id,
                    ApprovalDecision.approval_request_id.in_(req_ids),
                )
                .order_by(ApprovalDecision.sequence_order.asc())
            )
        )
        .scalars()
        .all()
    )
    decs_by_req: dict[UUID, list[ApprovalDecision]] = {}
    user_ids: set[UUID] = set()
    for r in reqs:
        if r.requested_by_user_id:
            user_ids.add(r.requested_by_user_id)
    for d in decisions:
        decs_by_req.setdefault(d.approval_request_id, []).append(d)
        user_ids.add(d.approver_user_id)

    users_by_id: dict[UUID, User] = {}
    if user_ids:
        u_rows = (await db.execute(select(User).where(User.id.in_(user_ids)))).scalars().all()
        users_by_id = {u.id: u for u in u_rows}
    titles_by_uid = await _get_member_job_titles(db, ctx.organization_id, user_ids)

    rounds = []
    for round_idx, r in enumerate(reqs, start=1):
        requester = users_by_id.get(r.requested_by_user_id) if r.requested_by_user_id else None
        r_decs = decs_by_req.get(r.id, [])
        first_pending_id = next((d.id for d in r_decs if d.decision == "pending"), None)
        rounds.append(
            {
                "id": str(r.id),
                "round_number": round_idx,
                "contract_id": str(r.contract_id),
                "title": r.title,
                "review_type": r.review_type or "approval",
                "instructions": r.instructions,
                "document_version_id": str(r.document_version_id)
                if r.document_version_id
                else None,
                "approval_stage": r.approval_stage,
                "lock_editing": bool(r.lock_editing),
                "approval_mode": r.approval_mode,
                "status": r.status,
                "requested_by_user_id": str(r.requested_by_user_id)
                if r.requested_by_user_id
                else None,
                "requested_by_name": requester.full_name if requester else "System",
                "requested_by_job_title": titles_by_uid.get(r.requested_by_user_id)
                if r.requested_by_user_id
                else None,
                "due_at": r.due_at.isoformat() if r.due_at else None,
                "created_at": r.created_at.isoformat(),
                "decisions": [
                    {
                        "id": str(d.id),
                        "approver_user_id": str(d.approver_user_id),
                        "approver_name": users_by_id[d.approver_user_id].full_name
                        if d.approver_user_id in users_by_id
                        else "Unknown",
                        "approver_email": users_by_id[d.approver_user_id].email
                        if d.approver_user_id in users_by_id
                        else None,
                        "approver_job_title": titles_by_uid.get(d.approver_user_id),
                        "sequence_order": d.sequence_order,
                        "decision": d.decision,
                        "comments": d.comments,
                        "decided_at": d.decided_at.isoformat() if d.decided_at else None,
                        "is_current_turn": (
                            r.status == "pending"
                            and d.decision == "pending"
                            and (r.approval_mode != "sequential" or first_pending_id == d.id)
                        ),
                    }
                    for d in r_decs
                ],
            }
        )
    # Return newest rounds first so the latest status is immediately visible
    rounds.reverse()
    return rounds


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
        review_type=payload.review_type,
        instructions=(payload.instructions.strip() or None) if payload.instructions else None,
        document_version_id=payload.document_version_id,
        approval_stage=payload.approval_stage,
        lock_editing=payload.lock_editing,
        approval_mode=payload.approval_mode,
        approver_user_ids=payload.approver_user_ids,
        sla_hours=payload.sla_hours,
        escalate_to_user_id=payload.escalate_to_user_id,
    )
    titles_by_uid = await _get_member_job_titles(db, ctx.organization_id, {ctx.user_id})
    await record_audit_log(
        db,
        action="approval.requested",
        resource_type="approval_request",
        resource_id=req.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        ip_address=ctx.ip_address,
        user_agent=ctx.user_agent,
        request_id=ctx.request_id,
        after_state={"title": req.title, "approval_mode": req.approval_mode},
        metadata={
            "contract_id": str(contract.id),
            "approval_title": req.title,
            "actor_job_title": titles_by_uid.get(ctx.user_id),
        },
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
    clean_comments = (payload.comments or "").strip()
    if payload.decision in ("rejected", "revision_requested") and not clean_comments:
        raise AppError(
            "Remarks are required when rejecting or requesting revisions.",
            code="REMARKS_REQUIRED",
            status_code=422,
        )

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
    mine.comments = clean_comments or None
    mine.decided_at = now

    contract = await db.get(Contract, req.contract_id)
    actor_titles = await _get_member_job_titles(db, ctx.organization_id, {ctx.user_id})
    actor_title = actor_titles.get(ctx.user_id)
    actor_user = await db.get(User, ctx.user_id)
    actor_label = (
        f"{actor_user.full_name} ({actor_title})"
        if actor_user and actor_title
        else (actor_user.full_name if actor_user else "Reviewer")
    )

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
                    action_url=f"/contracts/{contract.id}",
                )

    if new_req_status:
        req.status = new_req_status
        if contract and req.requested_by_user_id and req.requested_by_user_id != ctx.user_id:
            status_label = {
                "approved": "approved",
                "rejected": "rejected",
                "revision_requested": "requested revisions on",
            }.get(new_req_status, new_req_status)
            body = f"{actor_label} {status_label} '{contract.title}' ({req.title})."
            if clean_comments:
                body += f" Remarks: {clean_comments}"
            await notify_user(
                db,
                organization_id=ctx.organization_id,
                recipient_user_id=req.requested_by_user_id,
                event_type=f"approval_{new_req_status}",
                title=f"Approval update: {contract.contract_number}",
                body=body,
                entity_type="contract",
                entity_id=contract.id,
                action_url=f"/contracts/{contract.id}",
            )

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

    # Auto-resolve unread request/reminder notifications for this reviewer on decision
    from sqlalchemy import update

    from app.modules.notifications.models import Notification

    await db.execute(
        update(Notification)
        .where(
            Notification.organization_id == ctx.organization_id,
            Notification.recipient_user_id == ctx.user_id,
            Notification.entity_id == req.contract_id,
            Notification.event_type.in_(("approval_requested", "approval_reminder")),
            Notification.is_read.is_(False),
        )
        .values(is_read=True)
    )

    await record_audit_log(
        db,
        action=f"approval.{payload.decision}",
        resource_type="approval_request",
        resource_id=req.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        ip_address=ctx.ip_address,
        user_agent=ctx.user_agent,
        request_id=ctx.request_id,
        after_state={"decision": payload.decision, "request_status": req.status},
        metadata={
            "contract_id": str(req.contract_id),
            "approval_title": req.title,
            "comments": clean_comments or None,
            "actor_job_title": actor_title,
        },
    )
    await db.commit()
    return {
        "id": str(req.id),
        "status": req.status,
        "my_decision": mine.decision,
        "comments": mine.comments,
    }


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


async def renotify_approval(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    request_id: UUID,
) -> dict:
    """Resend email + in-app notification for pending approvers without duplicating assignments."""
    from app.core.config import settings
    from app.modules.notifications.email import enqueue_and_send_email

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
        raise AppError(
            "Only pending review or approval assignments can be renotified.",
            code="ASSIGNMENT_NOT_PENDING",
            status_code=422,
        )

    contract = await db.get(Contract, req.contract_id)
    decisions = (
        (
            await db.execute(
                select(ApprovalDecision)
                .where(
                    ApprovalDecision.organization_id == ctx.organization_id,
                    ApprovalDecision.approval_request_id == req.id,
                    ApprovalDecision.decision == "pending",
                )
                .order_by(ApprovalDecision.sequence_order.asc())
            )
        )
        .scalars()
        .all()
    )
    if not decisions:
        raise AppError(
            "No pending assignees remain for this request.",
            code="NO_PENDING_ASSIGNEES",
            status_code=422,
        )

    targets = decisions[:1] if req.approval_mode == "sequential" else decisions
    user_ids = [d.approver_user_id for d in targets]
    users = (await db.execute(select(User).where(User.id.in_(user_ids)))).scalars().all()
    users_by_id = {u.id: u for u in users}

    link = f"{settings.frontend_url.rstrip('/')}/contracts/{req.contract_id}"
    kind_label = "review" if req.review_type == "review" else "approval"
    reminded_emails: list[str] = []

    for d in targets:
        u = users_by_id.get(d.approver_user_id)
        if not u:
            continue
        await notify_user(
            db,
            organization_id=ctx.organization_id,
            recipient_user_id=u.id,
            event_type="approval_reminder",
            title=f"Reminder: {req.title}",
            body=(
                f"Reminder to complete your {kind_label} on "
                f"'{contract.title if contract else req.title}'."
            ),
            entity_type="contract",
            entity_id=req.contract_id,
            action_url=f"/contracts/{req.contract_id}",
        )
        from app.modules.notifications.templates import render_email_html

        await enqueue_and_send_email(
            db,
            recipient_email=u.email,
            subject=(
                f"Reminder: {req.title}"
                + (f" ({contract.contract_number})" if contract else "")
            ),
            template_key="approval_reminder",
            html_body=render_email_html(
                title=f"{kind_label.title()} reminder",
                eyebrow=f"Pending {kind_label.title()}",
                badge_label=f"{kind_label.title()} Pending",
                badge_tone="warning",
                greeting=f"Hello {u.full_name or u.email},",
                intro=(
                    f"This is a friendly reminder that your <strong>{kind_label}</strong> "
                    f"is awaiting action in Clausen."
                ),
                details=[
                    ("Contract", contract.title if contract else req.title),
                    ("Contract Number", contract.contract_number if contract else "—"),
                    ("Request", req.title),
                ],
                cta_label="Open Contract in Clausen",
                cta_url=link,
            ),
            text_body=(
                f"Hello {u.full_name or u.email},\n\n"
                f"Reminder: your {kind_label} is pending for "
                f"{contract.title if contract else req.title} ({req.title}).\n"
                f"Open contract: {link}\n"
            ),
            organization_id=ctx.organization_id,
            aggregate_type="approval_request",
            aggregate_id=req.id,
        )
        reminded_emails.append(u.email)

    await record_audit_log(
        db,
        action="approval.renotified",
        resource_type="approval_request",
        resource_id=req.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        ip_address=ctx.ip_address,
        user_agent=ctx.user_agent,
        request_id=ctx.request_id,
        after_state={"status": req.status, "recipients": reminded_emails},
        metadata={
            "contract_id": str(req.contract_id),
            "approval_title": req.title,
            "review_type": req.review_type or "approval",
        },
    )
    await db.commit()
    return {
        "id": str(req.id),
        "renotified": reminded_emails,
        "count": len(reminded_emails),
    }


async def get_todo_queue(db: AsyncSession, *, ctx: TenantContext) -> dict:
    """Centralized To Do queue aggregating approvals, tasks, obligations, signatures & renewals."""
    from datetime import date, timedelta

    from app.modules.collaboration.models import ActionItem
    from app.modules.contracts.models import ClauseDeviation
    from app.modules.renewals.models import ContractRenewal, Obligation
    from app.modules.signatures.models import SignatureParticipant, SignatureRequest

    today = date.today()
    now = datetime.now(UTC)
    horizon = today + timedelta(days=60)

    inbox = await list_approvals_inbox(db, ctx=ctx)
    pending_approvals = [
        {
            "id": i["decision_id"],
            "kind": "approval",
            "title": i["title"],
            "subtitle": f"{i['contract_number']} — {i['contract_title']}",
            "stage": i.get("approval_stage") or "creation",
            "contract_id": i["contract_id"],
            "contract_number": i["contract_number"],
            "due_date": i["due_at"][:10] if i["due_at"] else None,
            "is_overdue": bool(i["due_at"] and datetime.fromisoformat(i["due_at"]) < now),
            "status": "pending",
        }
        for i in inbox
        if i["is_my_turn"]
    ]

    # Pending clause deviations assigned to current user
    dev_rows = (
        await db.execute(
            select(ClauseDeviation, Contract)
            .join(
                Contract,
                (Contract.id == ClauseDeviation.contract_id)
                & (Contract.organization_id == ClauseDeviation.organization_id),
            )
            .where(
                ClauseDeviation.organization_id == ctx.organization_id,
                ClauseDeviation.assigned_approver_user_id == ctx.user_id,
                ClauseDeviation.status == "pending_approval",
                Contract.deleted_at.is_(None),
            )
            .order_by(ClauseDeviation.created_at.desc())
        )
    ).all()
    for dev, contract in dev_rows:
        pending_approvals.append(
            {
                "id": str(dev.id),
                "kind": "clause_deviation",
                "title": f"Clause deviation: {dev.clause_title}",
                "subtitle": f"{contract.contract_number} — {contract.title}",
                "stage": "clause_deviation",
                "contract_id": str(contract.id),
                "contract_number": contract.contract_number,
                "due_date": None,
                "is_overdue": False,
                "status": dev.severity,
            }
        )

    # Assigned action items (or unassigned created by me)
    from sqlalchemy import or_

    task_rows = (
        await db.execute(
            select(ActionItem, Contract)
            .join(
                Contract,
                (Contract.id == ActionItem.contract_id)
                & (Contract.organization_id == ActionItem.organization_id),
            )
            .where(
                ActionItem.organization_id == ctx.organization_id,
                ActionItem.status.in_(["open", "in_progress"]),
                or_(
                    ActionItem.assigned_to_user_id == ctx.user_id,
                    (ActionItem.assigned_to_user_id.is_(None))
                    & (ActionItem.created_by_user_id == ctx.user_id),
                ),
                Contract.deleted_at.is_(None),
            )
            .order_by(ActionItem.due_date.asc().nullslast())
        )
    ).all()
    tasks = [
        {
            "id": str(a.id),
            "kind": "task",
            "title": a.title,
            "subtitle": f"{c.contract_number} — {c.title}",
            "contract_id": str(c.id),
            "contract_number": c.contract_number,
            "due_date": a.due_date.date().isoformat() if a.due_date else None,
            "is_overdue": bool(a.due_date and a.due_date < now),
            "status": a.status,
        }
        for a, c in task_rows
    ]

    # Pending obligations assigned to me or on contracts I own
    obl_rows = (
        await db.execute(
            select(Obligation, Contract)
            .join(
                Contract,
                (Contract.id == Obligation.contract_id)
                & (Contract.organization_id == Obligation.organization_id),
            )
            .where(
                Obligation.organization_id == ctx.organization_id,
                Obligation.status.in_(["pending", "in_progress", "overdue"]),
                or_(
                    Obligation.assigned_to_user_id == ctx.user_id,
                    (Obligation.assigned_to_user_id.is_(None))
                    & (Contract.owner_user_id == ctx.user_id),
                ),
                Contract.deleted_at.is_(None),
            )
            .order_by(Obligation.due_date.asc().nullslast())
        )
    ).all()
    obligations = [
        {
            "id": str(o.id),
            "kind": "obligation",
            "title": o.title,
            "subtitle": f"{c.contract_number} — {c.title}",
            "contract_id": str(c.id),
            "contract_number": c.contract_number,
            "due_date": o.due_date.isoformat() if o.due_date else None,
            "is_overdue": bool(o.due_date and o.due_date < today),
            "status": "overdue" if (o.due_date and o.due_date < today) else o.status,
        }
        for o, c in obl_rows
    ]

    # Pending signatures matching my user_id or email
    sig_rows = (
        await db.execute(
            select(SignatureParticipant, SignatureRequest, Contract)
            .join(
                SignatureRequest,
                (SignatureRequest.id == SignatureParticipant.signature_request_id)
                & (SignatureRequest.organization_id == SignatureParticipant.organization_id),
            )
            .join(
                Contract,
                (Contract.id == SignatureRequest.contract_id)
                & (Contract.organization_id == SignatureRequest.organization_id),
            )
            .where(
                SignatureParticipant.organization_id == ctx.organization_id,
                SignatureParticipant.status.in_(["pending", "sent", "viewed"]),
                SignatureRequest.status.in_(["sent", "in_progress", "partially_signed"]),
                or_(
                    SignatureParticipant.user_id == ctx.user_id,
                    SignatureParticipant.email == ctx.user.email,
                ),
                Contract.deleted_at.is_(None),
            )
            .order_by(SignatureRequest.created_at.desc())
        )
    ).all()
    signatures = [
        {
            "id": str(p.id),
            "kind": "signature",
            "title": f"Sign: {sr.title}",
            "subtitle": f"{c.contract_number} — {c.title}",
            "contract_id": str(c.id),
            "contract_number": c.contract_number,
            "due_date": None,
            "is_overdue": False,
            "status": p.status,
        }
        for p, sr, c in sig_rows
    ]

    # Upcoming renewals (within 60 days) on contracts I own
    ren_rows = (
        await db.execute(
            select(ContractRenewal, Contract)
            .join(
                Contract,
                (Contract.id == ContractRenewal.contract_id)
                & (Contract.organization_id == ContractRenewal.organization_id),
            )
            .where(
                ContractRenewal.organization_id == ctx.organization_id,
                Contract.owner_user_id == ctx.user_id,
                ContractRenewal.status.in_(["upcoming", "notified"]),
                Contract.deleted_at.is_(None),
            )
        )
    ).all()
    renewals = []
    for r, c in ren_rows:
        target_d = r.notice_deadline_date or r.next_renewal_date or r.current_term_end
        if target_d and target_d <= horizon:
            renewals.append(
                {
                    "id": str(r.id),
                    "kind": "renewal",
                    "title": f"Renewal notice: {c.title}",
                    "subtitle": f"{c.contract_number} ({r.renewal_type})",
                    "contract_id": str(c.id),
                    "contract_number": c.contract_number,
                    "due_date": target_d.isoformat(),
                    "is_overdue": target_d < today,
                    "status": "overdue" if target_d < today else r.status,
                }
            )

    all_items = pending_approvals + tasks + obligations + signatures + renewals
    overdue_count = sum(1 for item in all_items if item["is_overdue"])
    return {
        "counts": {
            "total": len(all_items),
            "approvals": len(pending_approvals),
            "tasks": len(tasks),
            "obligations": len(obligations),
            "signatures": len(signatures),
            "renewals": len(renewals),
            "overdue": overdue_count,
        },
        "approvals": pending_approvals,
        "tasks": tasks,
        "obligations": obligations,
        "signatures": signatures,
        "renewals": renewals,
    }
