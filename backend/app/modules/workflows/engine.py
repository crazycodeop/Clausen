from collections import deque
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.modules.contracts.models import Contract, ContractStatus, ContractStatusHistory
from app.modules.notifications.service import notify_user
from app.modules.organizations.models import Department, OrganizationMembership
from app.modules.rbac.models import UserRoleAssignment
from app.modules.workflows.models import (
    ApprovalDecision,
    ApprovalRequest,
    WorkflowEdge,
    WorkflowInstance,
    WorkflowNode,
    WorkflowStepExecution,
)

MAX_STEPS_PER_INSTANCE = 100


def validate_workflow_graph(nodes: list[WorkflowNode], edges: list[WorkflowEdge]) -> None:
    """Validate structural integrity of a workflow graph before publishing."""
    triggers = [n for n in nodes if n.node_type == "trigger"]
    ends = [n for n in nodes if n.node_type == "end"]
    if len(triggers) != 1:
        raise AppError(
            "Workflow must contain exactly one trigger node.",
            code="WORKFLOW_INVALID_GRAPH",
            status_code=422,
        )
    if len(ends) < 1:
        raise AppError(
            "Workflow must contain at least one end node.",
            code="WORKFLOW_INVALID_GRAPH",
            status_code=422,
        )

    adj: dict[UUID, list[WorkflowEdge]] = {n.id: [] for n in nodes}
    for edge in edges:
        if edge.source_node_id in adj:
            adj[edge.source_node_id].append(edge)

    # Reachability BFS from trigger
    visited: set[UUID] = set()
    queue: deque[UUID] = deque([triggers[0].id])
    while queue:
        nid = queue.popleft()
        if nid in visited:
            continue
        visited.add(nid)
        for e in adj.get(nid, []):
            if e.target_node_id not in visited:
                queue.append(e.target_node_id)

    if len(visited) != len(nodes):
        raise AppError(
            "All workflow nodes must be reachable from the trigger node.",
            code="WORKFLOW_UNREACHABLE_NODES",
            status_code=422,
        )

    for node in nodes:
        if node.node_type == "condition":
            branches = {e.condition_branch for e in adj.get(node.id, [])}
            if not {"true", "false"} <= branches:
                raise AppError(
                    f"Condition node '{node.label}' must define both "
                    "'true' and 'false' outgoing edges.",
                    code="WORKFLOW_INVALID_CONDITION",
                    status_code=422,
                )


def _eval_rule(rule: dict[str, Any], ctx_data: dict[str, Any]) -> bool:
    field = str(rule.get("field", ""))
    op = str(rule.get("operator", "eq"))
    expected = rule.get("value")
    actual = ctx_data.get(field)

    if op == "is_empty":
        return actual is None or actual == "" or actual == []
    if op == "eq":
        return actual == expected
    if op == "neq":
        return actual != expected
    if op in ("gt", "gte", "lt", "lte"):
        try:
            a_num = float(actual)
            e_num = float(expected)
        except (TypeError, ValueError):
            return False
        if op == "gt":
            return a_num > e_num
        if op == "gte":
            return a_num >= e_num
        if op == "lt":
            return a_num < e_num
        return a_num <= e_num
    if op == "in":
        return actual in (expected if isinstance(expected, list) else [expected])
    if op == "contains":
        if isinstance(actual, list):
            return expected in actual
        return str(expected) in str(actual or "")
    return False


def evaluate_condition_node(config: dict[str, Any], ctx_data: dict[str, Any]) -> bool:
    """Safely evaluate declarative condition AST without eval()."""
    rules = config.get("rules") or []
    if not rules:
        return True
    logic = str(config.get("logic", "AND")).upper()
    results = [_eval_rule(r, ctx_data) for r in rules]
    return all(results) if logic == "AND" else any(results)


async def build_contract_eval_context(db: AsyncSession, contract: Contract) -> dict[str, Any]:
    return {
        "contract_id": str(contract.id),
        "contract_number": contract.contract_number,
        "title": contract.title,
        "category_id": str(contract.category_id),
        "status_id": str(contract.status_id),
        "department_id": str(contract.department_id) if contract.department_id else None,
        "contract_value": float(contract.contract_value)
        if contract.contract_value is not None
        else 0.0,
        "currency": contract.currency,
        "auto_renew": contract.auto_renew,
        "governing_law": contract.governing_law,
        **(contract.custom_metadata or {}),
    }


async def _resolve_assignees(
    db: AsyncSession,
    *,
    organization_id: UUID,
    contract: Contract,
    assignees: list[dict[str, Any]],
) -> list[UUID]:
    resolved: list[UUID] = []
    for spec in assignees:
        atype = spec.get("type")
        aid = spec.get("id")
        if atype == "user" and aid:
            resolved.append(UUID(str(aid)))
        elif atype == "contract_owner":
            resolved.append(contract.owner_user_id)
        elif atype == "dept_head" and contract.department_id:
            dept = await db.get(Department, contract.department_id)
            if dept and dept.head_user_id:
                resolved.append(dept.head_user_id)
        elif atype == "role" and aid:
            role_uuid = UUID(str(aid))
            user_ids = (
                (
                    await db.execute(
                        select(OrganizationMembership.user_id)
                        .join(
                            UserRoleAssignment,
                            (UserRoleAssignment.membership_id == OrganizationMembership.id)
                            & (
                                UserRoleAssignment.organization_id
                                == OrganizationMembership.organization_id
                            ),
                        )
                        .where(
                            OrganizationMembership.organization_id == organization_id,
                            OrganizationMembership.status == "active",
                            UserRoleAssignment.role_id == role_uuid,
                        )
                    )
                )
                .scalars()
                .all()
            )
            resolved.extend(user_ids)

    deduped = list(dict.fromkeys(resolved))
    return deduped or [contract.owner_user_id]


async def create_approval_request_for_contract(
    db: AsyncSession,
    *,
    organization_id: UUID,
    contract: Contract,
    requested_by_user_id: UUID,
    title: str,
    approval_mode: str,
    approver_user_ids: list[UUID],
    review_type: str = "approval",
    instructions: str | None = None,
    document_version_id: UUID | None = None,
    approval_stage: str = "creation",
    lock_editing: bool = False,
    sla_hours: int | None = None,
    escalate_to_user_id: UUID | None = None,
    workflow_instance_id: UUID | None = None,
    workflow_step_execution_id: UUID | None = None,
) -> ApprovalRequest:
    due_at = datetime.now(UTC) + timedelta(hours=sla_hours) if sla_hours else None
    req = ApprovalRequest(
        organization_id=organization_id,
        contract_id=contract.id,
        workflow_instance_id=workflow_instance_id,
        workflow_step_execution_id=workflow_step_execution_id,
        title=title,
        review_type=review_type,
        instructions=instructions,
        document_version_id=document_version_id,
        approval_stage=approval_stage,
        lock_editing=lock_editing,
        approval_mode=approval_mode,
        status="pending",
        due_at=due_at,
        escalate_to_user_id=escalate_to_user_id,
        requested_by_user_id=requested_by_user_id,
    )
    db.add(req)
    await db.flush()

    for idx, uid in enumerate(approver_user_ids, start=1):
        db.add(
            ApprovalDecision(
                organization_id=organization_id,
                approval_request_id=req.id,
                approver_user_id=uid,
                sequence_order=idx,
                decision="pending",
            )
        )

    await db.flush()

    # Notify first approver (sequential) or all approvers (parallel)
    kind_label = "Review" if review_type == "review" else "Approval"
    email_body = f"{title} for contract '{contract.title}'."
    if instructions:
        email_body += f"\n\nRemarks: {instructions}"
    to_notify = approver_user_ids[:1] if approval_mode == "sequential" else approver_user_ids
    for uid in to_notify:
        await notify_user(
            db,
            organization_id=organization_id,
            recipient_user_id=uid,
            event_type="approval_requested",
            title=f"{kind_label} requested: {contract.contract_number}",
            body=email_body,
            entity_type="contract",
            entity_id=contract.id,
            action_url=f"/contracts/{contract.id}",
        )

    return req


def _pick_edge(edges: list[WorkflowEdge], branch: str) -> WorkflowEdge | None:
    for e in edges:
        if e.condition_branch == branch:
            return e
    for e in edges:
        if e.condition_branch == "default":
            return e
    return edges[0] if edges else None


async def run_workflow_from_node(
    db: AsyncSession,
    *,
    instance: WorkflowInstance,
    start_node_id: UUID,
    actor_user_id: UUID,
) -> WorkflowInstance:
    """Execute workflow nodes deterministically until pause (approval), end, or max hops."""
    nodes = (
        (
            await db.execute(
                select(WorkflowNode).where(
                    WorkflowNode.organization_id == instance.organization_id,
                    WorkflowNode.workflow_version_id == instance.workflow_version_id,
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
                    WorkflowEdge.organization_id == instance.organization_id,
                    WorkflowEdge.workflow_version_id == instance.workflow_version_id,
                )
            )
        )
        .scalars()
        .all()
    )

    nodes_by_id = {n.id: n for n in nodes}
    edges_by_src: dict[UUID, list[WorkflowEdge]] = {}
    for e in edges:
        edges_by_src.setdefault(e.source_node_id, []).append(e)

    contract = await db.get(Contract, instance.contract_id)
    if not contract:
        instance.status = "failed"
        return instance

    current_node_id: UUID | None = start_node_id
    steps = 0

    while current_node_id is not None:
        steps += 1
        if steps > MAX_STEPS_PER_INSTANCE:
            instance.status = "failed"
            instance.completed_at = datetime.now(UTC)
            break

        node = nodes_by_id.get(current_node_id)
        if not node:
            instance.status = "failed"
            instance.completed_at = datetime.now(UTC)
            break

        step = WorkflowStepExecution(
            organization_id=instance.organization_id,
            workflow_instance_id=instance.id,
            workflow_node_id=node.id,
            status="completed",
            input_data={"node_type": node.node_type, "label": node.label},
            output_data={},
            completed_at=datetime.now(UTC),
        )
        db.add(step)
        await db.flush()

        out_edges = edges_by_src.get(node.id, [])

        if node.node_type == "trigger":
            next_edge = _pick_edge(out_edges, "default")
            current_node_id = next_edge.target_node_id if next_edge else None

        elif node.node_type == "condition":
            ctx_data = await build_contract_eval_context(db, contract)
            matched = evaluate_condition_node(node.config or {}, ctx_data)
            branch = "true" if matched else "false"
            step.output_data = {"branch": branch}
            next_edge = _pick_edge(out_edges, branch)
            current_node_id = next_edge.target_node_id if next_edge else None

        elif node.node_type == "approval":
            cfg = node.config or {}
            mode = str(cfg.get("mode", "sequential"))
            assignees = cfg.get("assignees") or [{"type": "contract_owner"}]
            user_ids = await _resolve_assignees(
                db,
                organization_id=instance.organization_id,
                contract=contract,
                assignees=assignees,
            )
            step.status = "waiting_approval"
            step.completed_at = None
            req = await create_approval_request_for_contract(
                db,
                organization_id=instance.organization_id,
                contract=contract,
                requested_by_user_id=actor_user_id,
                title=node.label,
                approval_mode=mode,
                approver_user_ids=user_ids,
                sla_hours=cfg.get("sla_hours"),
                escalate_to_user_id=UUID(str(cfg["escalate_to_user_id"]))
                if cfg.get("escalate_to_user_id")
                else None,
                workflow_instance_id=instance.id,
                workflow_step_execution_id=step.id,
            )
            step.output_data = {"approval_request_id": str(req.id)}
            instance.status = "waiting_approval"
            return instance

        elif node.node_type == "notification":
            cfg = node.config or {}
            recipients = await _resolve_assignees(
                db,
                organization_id=instance.organization_id,
                contract=contract,
                assignees=cfg.get("assignees") or [{"type": "contract_owner"}],
            )
            for uid in recipients:
                await notify_user(
                    db,
                    organization_id=instance.organization_id,
                    recipient_user_id=uid,
                    event_type="workflow_notification",
                    title=cfg.get("title") or f"{node.label}: {contract.contract_number}",
                    body=cfg.get("message") or f"Workflow update on '{contract.title}'.",
                    entity_type="contract",
                    entity_id=contract.id,
                    action_url=f"/contracts/{contract.id}",
                )
            next_edge = _pick_edge(out_edges, "default")
            current_node_id = next_edge.target_node_id if next_edge else None

        elif node.node_type == "action":
            cfg = node.config or {}
            action_type = cfg.get("action_type")
            params = cfg.get("params") or {}
            if action_type == "set_status" and params.get("status_slug"):
                target_st = (
                    await db.execute(
                        select(ContractStatus).where(
                            ContractStatus.organization_id == instance.organization_id,
                            ContractStatus.slug == params["status_slug"],
                        )
                    )
                ).scalar_one_or_none()
                if target_st:
                    old_id = contract.status_id
                    contract.status_id = target_st.id
                    db.add(
                        ContractStatusHistory(
                            organization_id=instance.organization_id,
                            contract_id=contract.id,
                            from_status_id=old_id,
                            to_status_id=target_st.id,
                            changed_by_user_id=actor_user_id,
                            workflow_instance_id=instance.id,
                            reason=f"Workflow action: {node.label}",
                        )
                    )
            step.output_data = {"action_type": action_type}
            next_edge = _pick_edge(out_edges, "default")
            current_node_id = next_edge.target_node_id if next_edge else None

        elif node.node_type == "end":
            outcome = (node.config or {}).get("outcome", "completed")
            instance.status = (
                outcome if outcome in ("completed", "rejected", "cancelled") else "completed"
            )
            instance.completed_at = datetime.now(UTC)
            current_node_id = None
        else:
            next_edge = _pick_edge(out_edges, "default")
            current_node_id = next_edge.target_node_id if next_edge else None

    if instance.status == "running":
        instance.status = "completed"
        instance.completed_at = datetime.now(UTC)

    await db.flush()
    return instance
