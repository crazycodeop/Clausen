"""Single source of truth for live contract lifecycle stage labels."""

from collections.abc import Iterable
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.contracts.models import Contract, ContractStatus
from app.modules.signatures.models import SignatureRequest
from app.modules.workflows.models import ApprovalRequest


def resolve_stage_label(
    *,
    stopped: bool,
    fallback_name: str,
    fallback_tone: str,
    sig_statuses: Iterable[str],
    approvals_desc: list[tuple[str, str]],
) -> tuple[str, str]:
    """Resolve live (stage_label, color_token) from workflow & signature state.

    `approvals_desc` must contain `(status, review_type)` tuples ordered newest first.
    """
    if stopped:
        return "Stopped", "danger"

    sig_list = list(sig_statuses)
    if any(s == "completed" for s in sig_list):
        return "Executed", "success"
    if any(s in ("sent", "partially_signed", "pending", "in_progress") for s in sig_list):
        return "Under Execution", "info"

    pending = next((r for r in approvals_desc if r[0] == "pending"), None)
    if pending:
        return ("Under Review", "info") if pending[1] == "review" else ("Under Approval", "warning")

    if approvals_desc:
        latest_status, latest_type = approvals_desc[0]
        if latest_status == "approved":
            return ("Reviewed" if latest_type == "review" else "Approved"), "success"
        if latest_status == "revision_requested":
            return "Returned", "warning"
        if latest_status == "rejected":
            return "Rejected", "danger"

    return fallback_name or "Draft", fallback_tone or "neutral"


async def compute_live_stages_map(
    db: AsyncSession,
    org_id: UUID,
    contracts: list[Contract],
) -> dict[UUID, tuple[str, str]]:
    """Batch-compute live (stage_label, color_token) for a list of contracts."""
    if not contracts:
        return {}

    cids = [c.id for c in contracts]
    status_ids = {c.status_id for c in contracts if c.status_id}
    statuses_by_id: dict[UUID, ContractStatus] = {}
    if status_ids:
        st_rows = (
            (
                await db.execute(
                    select(ContractStatus).where(
                        ContractStatus.organization_id == org_id,
                        ContractStatus.id.in_(status_ids),
                    )
                )
            )
            .scalars()
            .all()
        )
        statuses_by_id = {s.id: s for s in st_rows}

    sigs_by_cid: dict[UUID, list[str]] = {}
    for cid, status in (
        await db.execute(
            select(SignatureRequest.contract_id, SignatureRequest.status).where(
                SignatureRequest.organization_id == org_id,
                SignatureRequest.contract_id.in_(cids),
            )
        )
    ).all():
        sigs_by_cid.setdefault(cid, []).append(status)

    apprs_by_cid: dict[UUID, list[tuple[str, str]]] = {}
    for cid, status, rtype in (
        await db.execute(
            select(
                ApprovalRequest.contract_id,
                ApprovalRequest.status,
                ApprovalRequest.review_type,
            )
            .where(
                ApprovalRequest.organization_id == org_id,
                ApprovalRequest.contract_id.in_(cids),
            )
            .order_by(ApprovalRequest.created_at.desc())
        )
    ).all():
        apprs_by_cid.setdefault(cid, []).append((status, rtype or "approval"))

    result: dict[UUID, tuple[str, str]] = {}
    for c in contracts:
        st = statuses_by_id.get(c.status_id) if c.status_id else None
        result[c.id] = resolve_stage_label(
            stopped=bool(c.stopped_at),
            fallback_name=st.name if st else "Draft",
            fallback_tone=st.color_token if st else "neutral",
            sig_statuses=sigs_by_cid.get(c.id, ()),
            approvals_desc=apprs_by_cid.get(c.id, []),
        )
    return result
