"""Dynamic enterprise CLM report builder with XLSX, PDF, and CSV exporters.

Supports 8 real PostgreSQL-backed datasets with shared live filtering, KPI summaries,
stage breakdowns, and zero hardcoded/mock metrics.
"""

import csv
import io
from datetime import UTC, date, datetime
from typing import Any
from uuid import UUID

from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from reportlab.graphics.charts.barcharts import HorizontalBarChart
from reportlab.graphics.shapes import Drawing, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    HRFlowable,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.audit.models import AuditLog
from app.modules.auth.models import User
from app.modules.collaboration.models import ActionItem
from app.modules.contracts.models import (
    Contract,
    ContractCategory,
    ContractParty,
)
from app.modules.contracts.stage import compute_live_stages_map
from app.modules.counterparties.models import Counterparty
from app.modules.organizations.models import OrganizationMembership
from app.modules.renewals.models import Obligation
from app.modules.signatures.models import (
    SignatureParticipant,
    SignatureProvider,
    SignatureRequest,
)
from app.modules.workflows.models import (
    ApprovalDecision,
    ApprovalRequest,
)

DATASET_LABELS: dict[str, str] = {
    "contracts_portfolio": "Contracts Portfolio",
    "expiring_renewals": "Upcoming Renewals & Expiries",
    "approval_turnaround": "Approval & Review Turnaround",
    "execution_signing": "Execution & Signing Status",
    "obligations_tracker": "Obligations Tracker",
    "team_workload": "Team Workload",
    "stopped_rejected": "Stopped, Rejected & Returned",
    "audit_summary": "Audit Events Summary",
}

DATASET_OPTIONS: list[dict[str, str]] = [
    {"value": k, "label": v} for k, v in DATASET_LABELS.items()
]

BRAND_HEX = "1B4673"
BRAND_DARK_HEX = "143558"
SUBTLE_HEX = "F4F6F9"
BORDER_HEX = "DCE2EA"
TEXT_HEX = "111827"
MUTED_HEX = "6B7280"

_PDF_FONT_REGULAR = "Helvetica"
_PDF_FONT_BOLD = "Helvetica-Bold"
_FONTS_REGISTERED = False


def _ensure_pdf_fonts() -> tuple[str, str]:
    """Register Unicode TTF fonts so the INR symbol (₹) renders cleanly in PDFs."""
    global _PDF_FONT_REGULAR, _PDF_FONT_BOLD, _FONTS_REGISTERED
    if _FONTS_REGISTERED:
        return _PDF_FONT_REGULAR, _PDF_FONT_BOLD
    _FONTS_REGISTERED = True
    candidates = [
        (
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            "ClausenSans",
            "ClausenSans-Bold",
        ),
        (
            "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
            "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
            "ClausenNoto",
            "ClausenNoto-Bold",
        ),
    ]
    for reg_path, bold_path, reg_name, bold_name in candidates:
        try:
            pdfmetrics.registerFont(TTFont(reg_name, reg_path))
            try:
                pdfmetrics.registerFont(TTFont(bold_name, bold_path))
                _PDF_FONT_BOLD = bold_name
            except Exception:
                _PDF_FONT_BOLD = reg_name
            _PDF_FONT_REGULAR = reg_name
            return _PDF_FONT_REGULAR, _PDF_FONT_BOLD
        except Exception:
            continue
    return _PDF_FONT_REGULAR, _PDF_FONT_BOLD


def _parse_date(val: Any) -> date | None:
    if not val:
        return None
    if isinstance(val, date):
        return val
    try:
        return date.fromisoformat(str(val)[:10])
    except Exception:
        return None


def _fmt_inr(val: float | int | None) -> str:
    n = float(val or 0)
    # Indian digit grouping for clean INR display
    sign = "-" if n < 0 else ""
    n = abs(n)
    whole, _, frac = f"{n:.2f}".partition(".")
    if len(whole) > 3:
        last3 = whole[-3:]
        rest = whole[:-3]
        groups = []
        while len(rest) > 2:
            groups.insert(0, rest[-2:])
            rest = rest[:-2]
        if rest:
            groups.insert(0, rest)
        whole = ",".join(groups) + "," + last3
    if frac == "00":
        return f"{sign}₹{whole}"
    return f"{sign}₹{whole}.{frac}"


def describe_filters(filters: dict[str, Any]) -> str:
    parts = []
    if filters.get("date_from"):
        parts.append(f"From {filters['date_from']}")
    if filters.get("date_to"):
        parts.append(f"To {filters['date_to']}")
    if filters.get("stage"):
        parts.append(f"Stage: {filters['stage']}")
    if filters.get("q"):
        parts.append(f"Search: {filters['q']}")
    if filters.get("category_id"):
        parts.append("Filtered by category")
    if filters.get("counterparty_id"):
        parts.append("Filtered by organization")
    if filters.get("owner_user_id"):
        parts.append("Filtered by owner")
    return " · ".join(parts) if parts else "All records (no filters)"


async def build_report_dataset(
    db: AsyncSession,
    *,
    org_id: UUID,
    report_type: str,
    filters: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Query PostgreSQL and build a normalized, filter-aware report dataset."""
    f = filters or {}
    date_from = _parse_date(f.get("date_from"))
    date_to = _parse_date(f.get("date_to"))
    stage_filter = str(f.get("stage") or "").strip()
    q_filter = str(f.get("q") or "").strip().lower()
    category_id = str(f.get("category_id") or "").strip()
    counterparty_id = str(f.get("counterparty_id") or "").strip()
    owner_user_id = str(f.get("owner_user_id") or "").strip()
    today = datetime.now(UTC).date()

    # Load shared lookup maps once (zero N+1)
    contracts = (
        (
            await db.execute(
                select(Contract)
                .where(Contract.organization_id == org_id, Contract.deleted_at.is_(None))
                .order_by(Contract.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    stage_map = await compute_live_stages_map(db, org_id, contracts)
    contracts_by_id = {c.id: c for c in contracts}

    cats = {
        r.id: r.name
        for r in (
            await db.execute(
                select(ContractCategory).where(ContractCategory.organization_id == org_id)
            )
        )
        .scalars()
        .all()
    }
    cps = {
        r.id: r.legal_name
        for r in (
            await db.execute(
                select(Counterparty).where(Counterparty.organization_id == org_id)
            )
        )
        .scalars()
        .all()
    }
    party_by_cid: dict[UUID, tuple[UUID, str]] = {}
    for cp_row in (
        (
            await db.execute(
                select(ContractParty).where(
                    ContractParty.organization_id == org_id,
                    ContractParty.party_role != "internal",
                )
            )
        )
        .scalars()
        .all()
    ):
        if cp_row.contract_id not in party_by_cid or cp_row.is_primary:
            party_by_cid[cp_row.contract_id] = (
                cp_row.counterparty_id,
                cps.get(cp_row.counterparty_id, "—"),
            )

    user_ids = {c.owner_user_id for c in contracts if c.owner_user_id}
    members = (
        (
            await db.execute(
                select(OrganizationMembership).where(
                    OrganizationMembership.organization_id == org_id,
                    OrganizationMembership.status == "active",
                )
            )
        )
        .scalars()
        .all()
    )
    user_ids.update(m.user_id for m in members)
    users_by_id: dict[UUID, User] = {}
    if user_ids:
        users_by_id = {
            u.id: u
            for u in (await db.execute(select(User).where(User.id.in_(user_ids)))).scalars().all()
        }

    def _matches_contract_filters(c: Contract) -> bool:
        sname, _ = stage_map.get(c.id, ("Draft", "neutral"))
        if stage_filter and sname.lower() != stage_filter.lower():
            return False
        if category_id and str(c.category_id or "") != category_id:
            return False
        if owner_user_id and str(c.owner_user_id or "") != owner_user_id:
            return False
        cp_info = party_by_cid.get(c.id)
        if counterparty_id and (not cp_info or str(cp_info[0]) != counterparty_id):
            return False
        c_date = c.created_at.date() if c.created_at else None
        if date_from and c_date and c_date < date_from:
            return False
        if date_to and c_date and c_date > date_to:
            return False
        if q_filter:
            cp_name = cp_info[1] if cp_info else ""
            haystack = f"{c.contract_number} {c.title} {cp_name} {sname}".lower()
            if q_filter not in haystack:
                return False
        return True

    # Build stage breakdown helper for charts & summary sheet
    filtered_contracts = [c for c in contracts if _matches_contract_filters(c)]
    stage_counts: dict[str, dict[str, Any]] = {}
    for c in filtered_contracts:
        sname, _ = stage_map.get(c.id, ("Draft", "neutral"))
        b = stage_counts.setdefault(sname, {"stage": sname, "count": 0, "value": 0.0})
        b["count"] += 1
        b["value"] += float(c.contract_value or 0)
    by_stage = sorted(stage_counts.values(), key=lambda x: (-x["count"], x["stage"]))

    total_value = sum(float(c.contract_value or 0) for c in filtered_contracts)
    kpis: list[tuple[str, str]] = [
        ("Contracts", str(len(filtered_contracts))),
        ("Portfolio Value", _fmt_inr(total_value)),
    ]

    headers: list[str] = []
    col_types: list[str] = []  # "text" | "number" | "currency" | "date"
    rows: list[list[Any]] = []

    if report_type == "contracts_portfolio":
        headers = [
            "Contract #",
            "Title",
            "Stage",
            "Category",
            "Counterparty",
            "Owner",
            "Currency",
            "Value",
            "Effective Date",
            "Expiry Date",
            "Auto Renew",
            "Created Date",
        ]
        col_types = [
            "text",
            "text",
            "text",
            "text",
            "text",
            "text",
            "text",
            "currency",
            "date",
            "date",
            "text",
            "date",
        ]
        for c in filtered_contracts:
            sname, _ = stage_map.get(c.id, ("Draft", "neutral"))
            cp_name = party_by_cid.get(c.id, (None, "—"))[1]
            owner = users_by_id.get(c.owner_user_id) if c.owner_user_id else None
            rows.append(
                [
                    c.contract_number,
                    c.title,
                    sname,
                    cats.get(c.category_id, "—"),
                    cp_name,
                    owner.full_name if owner else "—",
                    c.currency or "INR",
                    float(c.contract_value or 0),
                    c.effective_date.isoformat() if c.effective_date else "",
                    c.expiry_date.isoformat() if c.expiry_date else "",
                    "Yes" if c.auto_renew else "No",
                    c.created_at.date().isoformat() if c.created_at else "",
                ]
            )
        executed = sum(
            1 for c in filtered_contracts if stage_map.get(c.id, ("", ""))[0] == "Executed"
        )
        in_prog = sum(
            1
            for c in filtered_contracts
            if stage_map.get(c.id, ("", ""))[0]
            in ("Under Review", "Under Approval", "Under Execution")
        )
        kpis.extend([("Executed", str(executed)), ("In Progress", str(in_prog))])

    elif report_type == "expiring_renewals":
        headers = [
            "Contract #",
            "Title",
            "Stage",
            "Counterparty",
            "Owner",
            "Expiry Date",
            "Days Left",
            "Renewal Date",
            "Notice Days",
            "Auto Renew",
            "Value",
        ]
        col_types = [
            "text",
            "text",
            "text",
            "text",
            "text",
            "date",
            "number",
            "date",
            "number",
            "text",
            "currency",
        ]
        exp_items = [c for c in filtered_contracts if c.expiry_date is not None]
        exp_items.sort(key=lambda c: c.expiry_date)
        due_30 = 0
        for c in exp_items:
            days_left = (c.expiry_date - today).days
            if 0 <= days_left <= 30:
                due_30 += 1
            sname, _ = stage_map.get(c.id, ("Draft", "neutral"))
            cp_name = party_by_cid.get(c.id, (None, "—"))[1]
            owner = users_by_id.get(c.owner_user_id) if c.owner_user_id else None
            rows.append(
                [
                    c.contract_number,
                    c.title,
                    sname,
                    cp_name,
                    owner.full_name if owner else "—",
                    c.expiry_date.isoformat(),
                    days_left,
                    c.renewal_date.isoformat() if c.renewal_date else "",
                    c.notice_period_days or 0,
                    "Yes" if c.auto_renew else "No",
                    float(c.contract_value or 0),
                ]
            )
        kpis = [
            ("Tracked Expiries", str(len(exp_items))),
            ("Expiring ≤ 30 Days", str(due_30)),
            ("Auto-Renew", str(sum(1 for c in exp_items if c.auto_renew))),
            ("Value at Stake", _fmt_inr(sum(float(c.contract_value or 0) for c in exp_items))),
        ]

    elif report_type == "approval_turnaround":
        headers = [
            "Contract #",
            "Title",
            "Round Type",
            "Request",
            "Reviewer / Approver",
            "Decision",
            "Requested At",
            "Decided At",
            "Hours",
            "Remarks",
        ]
        col_types = [
            "text",
            "text",
            "text",
            "text",
            "text",
            "text",
            "date",
            "date",
            "number",
            "text",
        ]
        decs = (
            await db.execute(
                select(ApprovalDecision, ApprovalRequest)
                .join(
                    ApprovalRequest,
                    (ApprovalRequest.id == ApprovalDecision.approval_request_id)
                    & (ApprovalRequest.organization_id == ApprovalDecision.organization_id),
                )
                .where(ApprovalDecision.organization_id == org_id)
                .order_by(ApprovalRequest.created_at.desc())
            )
        ).all()
        extra_uids = {d.approver_user_id for d, _ in decs} - set(users_by_id)
        if extra_uids:
            extra_rows = (
                (await db.execute(select(User).where(User.id.in_(extra_uids)))).scalars().all()
            )
            for u in extra_rows:
                users_by_id[u.id] = u
        durations: list[float] = []
        pending_cnt = 0
        for d, r in decs:
            c = contracts_by_id.get(r.contract_id)
            if c and not _matches_contract_filters(c):
                continue
            hrs: float | str = ""
            if d.decided_at and r.created_at:
                delta_h = round(max(0.0, (d.decided_at - r.created_at).total_seconds() / 3600), 1)
                hrs = delta_h
                durations.append(delta_h)
            if d.decision == "pending":
                pending_cnt += 1
            approver = users_by_id.get(d.approver_user_id)
            rows.append(
                [
                    c.contract_number if c else "—",
                    c.title if c else "—",
                    (r.review_type or "approval").title(),
                    r.title,
                    approver.full_name if approver else "—",
                    (d.decision or "pending").replace("_", " ").title(),
                    r.created_at.strftime("%Y-%m-%d %H:%M") if r.created_at else "",
                    d.decided_at.strftime("%Y-%m-%d %H:%M") if d.decided_at else "",
                    hrs,
                    d.comments or r.instructions or "",
                ]
            )
        avg_h = round(sum(durations) / len(durations), 1) if durations else 0.0
        kpis = [
            ("Total Decisions", str(len(rows))),
            ("Pending", str(pending_cnt)),
            ("Avg Turnaround", f"{avg_h} hrs"),
            ("Completed", str(len(durations))),
        ]

    elif report_type == "execution_signing":
        headers = [
            "Contract #",
            "Title",
            "Envelope Status",
            "Provider",
            "Signer Name",
            "Signer Email",
            "Party Role",
            "Signer Status",
            "Order",
            "Sent At",
            "Signed At",
        ]
        col_types = [
            "text",
            "text",
            "text",
            "text",
            "text",
            "text",
            "text",
            "text",
            "number",
            "date",
            "date",
        ]
        provs = {
            p.id: p.display_name
            for p in (
                await db.execute(
                    select(SignatureProvider).where(SignatureProvider.organization_id == org_id)
                )
            )
            .scalars()
            .all()
        }
        sig_rows = (
            await db.execute(
                select(SignatureParticipant, SignatureRequest)
                .join(
                    SignatureRequest,
                    (SignatureRequest.id == SignatureParticipant.signature_request_id)
                    & (SignatureRequest.organization_id == SignatureParticipant.organization_id),
                )
                .where(
                    SignatureRequest.organization_id == org_id,
                    SignatureRequest.status != "cancelled",
                )
                .order_by(
                    SignatureRequest.created_at.desc(),
                    SignatureParticipant.routing_order.asc(),
                )
            )
        ).all()
        signed_cnt = 0
        waiting_cnt = 0
        for part, req in sig_rows:
            c = contracts_by_id.get(req.contract_id)
            if c and not _matches_contract_filters(c):
                continue
            if part.status == "signed":
                signed_cnt += 1
            elif part.status in ("sent", "waiting"):
                waiting_cnt += 1
            rows.append(
                [
                    c.contract_number if c else "—",
                    c.title if c else "—",
                    req.status.replace("_", " ").title(),
                    provs.get(req.signature_provider_id, "Sandbox"),
                    part.name,
                    part.email,
                    "Internal" if part.participant_type == "internal" else "Counterparty",
                    part.status.replace("_", " ").title(),
                    part.routing_order,
                    req.created_at.strftime("%Y-%m-%d %H:%M") if req.created_at else "",
                    part.signed_at.strftime("%Y-%m-%d %H:%M") if part.signed_at else "",
                ]
            )
        kpis = [
            ("Signer Entries", str(len(rows))),
            ("Signed", str(signed_cnt)),
            ("Awaiting / Waiting", str(waiting_cnt)),
            (
                "Executed Contracts",
                str(
                    sum(
                        1
                        for c in filtered_contracts
                        if stage_map.get(c.id, ("", ""))[0] == "Executed"
                    )
                ),
            ),
        ]

    elif report_type == "obligations_tracker":
        headers = ["Contract #", "Obligation", "Type", "Status", "Due Date", "Days Remaining"]
        col_types = ["text", "text", "text", "text", "date", "number"]
        obs = (
            (
                await db.execute(
                    select(Obligation)
                    .where(Obligation.organization_id == org_id)
                    .order_by(Obligation.due_date.asc())
                )
            )
            .scalars()
            .all()
        )
        overdue = 0
        for o in obs:
            c = contracts_by_id.get(o.contract_id)
            if c and not _matches_contract_filters(c):
                continue
            days_left: int | str = ""
            if o.due_date:
                days_left = (o.due_date - today).days
                if days_left < 0 and o.status not in ("completed", "waived"):
                    overdue += 1
            rows.append(
                [
                    c.contract_number if c else "—",
                    o.title,
                    (o.obligation_type or "").replace("_", " ").title(),
                    (o.status or "").replace("_", " ").title(),
                    o.due_date.isoformat() if o.due_date else "",
                    days_left,
                ]
            )
        kpis = [
            ("Total Obligations", str(len(rows))),
            ("Overdue", str(overdue)),
            (
                "Open",
                str(sum(1 for r in rows if r[3].lower() not in ("completed", "waived"))),
            ),
            ("Completed", str(sum(1 for r in rows if r[3].lower() == "completed"))),
        ]

    elif report_type == "team_workload":
        headers = [
            "Member",
            "Email",
            "Owned Contracts",
            "Pending Approvals",
            "Open Tasks",
            "Portfolio Value",
        ]
        col_types = ["text", "text", "number", "number", "number", "currency"]
        for m in members:
            u = users_by_id.get(m.user_id)
            if not u:
                continue
            owned = [c for c in contracts if c.owner_user_id == u.id]
            pending_ap = (
                await db.execute(
                    select(ApprovalDecision).where(
                        ApprovalDecision.organization_id == org_id,
                        ApprovalDecision.approver_user_id == u.id,
                        ApprovalDecision.decision == "pending",
                    )
                )
            ).scalars().all()
            open_tasks = (
                await db.execute(
                    select(ActionItem).where(
                        ActionItem.organization_id == org_id,
                        ActionItem.assigned_to_user_id == u.id,
                        ActionItem.status != "completed",
                    )
                )
            ).scalars().all()
            rows.append(
                [
                    u.full_name or u.email,
                    u.email,
                    len(owned),
                    len(pending_ap),
                    len(open_tasks),
                    sum(float(c.contract_value or 0) for c in owned),
                ]
            )
        kpis = [
            ("Active Members", str(len(rows))),
            ("Owned Contracts", str(sum(int(r[2]) for r in rows))),
            ("Pending Approvals", str(sum(int(r[3]) for r in rows))),
            ("Open Tasks", str(sum(int(r[4]) for r in rows))),
        ]

    elif report_type == "stopped_rejected":
        headers = [
            "Contract #",
            "Title",
            "Stage",
            "Counterparty",
            "Owner",
            "Reason / Remarks",
            "Updated Date",
        ]
        col_types = ["text", "text", "text", "text", "text", "text", "date"]
        for c in filtered_contracts:
            sname, _ = stage_map.get(c.id, ("Draft", "neutral"))
            if sname not in ("Stopped", "Rejected", "Returned"):
                continue
            cp_name = party_by_cid.get(c.id, (None, "—"))[1]
            owner = users_by_id.get(c.owner_user_id) if c.owner_user_id else None
            reason = c.stop_reason or ""
            if not reason:
                last_dec = (
                    await db.execute(
                        select(ApprovalDecision.comments)
                        .join(
                            ApprovalRequest,
                            ApprovalRequest.id == ApprovalDecision.approval_request_id,
                        )
                        .where(
                            ApprovalRequest.organization_id == org_id,
                            ApprovalRequest.contract_id == c.id,
                            ApprovalDecision.decision.in_(("rejected", "revision_requested")),
                        )
                        .order_by(ApprovalDecision.decided_at.desc())
                        .limit(1)
                    )
                ).scalar_one_or_none()
                reason = last_dec or ""
            rows.append(
                [
                    c.contract_number,
                    c.title,
                    sname,
                    cp_name,
                    owner.full_name if owner else "—",
                    reason,
                    c.updated_at.date().isoformat() if c.updated_at else "",
                ]
            )
        kpis = [
            ("Total Flagged", str(len(rows))),
            ("Stopped", str(sum(1 for r in rows if r[2] == "Stopped"))),
            ("Rejected", str(sum(1 for r in rows if r[2] == "Rejected"))),
            ("Returned", str(sum(1 for r in rows if r[2] == "Returned"))),
        ]

    else:  # audit_summary
        headers = ["Timestamp", "Action", "Resource Type", "Actor Type", "IP Address"]
        col_types = ["date", "text", "text", "text", "text"]
        stmt = (
            select(AuditLog)
            .where(AuditLog.organization_id == org_id)
            .order_by(AuditLog.created_at.desc())
            .limit(500)
        )
        auds = (await db.execute(stmt)).scalars().all()
        for a in auds:
            if date_from and a.created_at.date() < date_from:
                continue
            if date_to and a.created_at.date() > date_to:
                continue
            if q_filter and q_filter not in f"{a.action} {a.resource_type} {a.actor_type}".lower():
                continue
            rows.append(
                [
                    a.created_at.strftime("%Y-%m-%d %H:%M:%S"),
                    a.action,
                    a.resource_type,
                    a.actor_type,
                    a.ip_address or "—",
                ]
            )
        kpis = [
            ("Audit Events", str(len(rows))),
            ("Date Filter", "Active" if (date_from or date_to) else "Latest 500"),
        ]

    return {
        "report_type": report_type,
        "dataset_label": DATASET_LABELS.get(report_type, report_type.replace("_", " ").title()),
        "filters_summary": describe_filters(f),
        "generated_at": datetime.now(UTC).strftime("%Y-%m-%d %H:%M UTC"),
        "kpis": [{"label": k, "value": v} for k, v in kpis],
        "by_stage": by_stage,
        "headers": headers,
        "col_types": col_types,
        "rows": rows,
        "total_rows": len(rows),
    }


def export_csv_bytes(dataset: dict[str, Any]) -> bytes:
    """Export UTF-8 with BOM so Excel renders the ₹ symbol cleanly."""
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(dataset["headers"])
    writer.writerows(dataset["rows"])
    return buf.getvalue().encode("utf-8-sig")


def export_xlsx_bytes(dataset: dict[str, Any], *, org_name: str = "Clausen") -> bytes:
    """Build a multi-sheet, styled, formula-backed Excel workbook with chart."""
    wb = Workbook()

    brand_fill = PatternFill(start_color=BRAND_HEX, end_color=BRAND_HEX, fill_type="solid")
    subtle_fill = PatternFill(start_color=SUBTLE_HEX, end_color=SUBTLE_HEX, fill_type="solid")
    zebra_fill = PatternFill(start_color="FAFBFD", end_color="FAFBFD", fill_type="solid")
    thin_side = Side(style="thin", color=BORDER_HEX)
    box_border = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)

    # Sheet 1: Executive Summary
    ws_sum = wb.active
    ws_sum.title = "Summary"
    ws_sum.sheet_view.showGridLines = False

    ws_sum.merge_cells("A1:E1")
    ws_sum["A1"] = f"{org_name} — {dataset['dataset_label']}"
    ws_sum["A1"].font = Font(name="Calibri", size=16, bold=True, color="FFFFFF")
    ws_sum["A1"].fill = brand_fill
    ws_sum["A1"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws_sum.row_dimensions[1].height = 34

    ws_sum.merge_cells("A2:E2")
    ws_sum["A2"] = (
        f"Generated: {dataset['generated_at']}   |   Filters: {dataset['filters_summary']}"
    )
    ws_sum["A2"].font = Font(name="Calibri", size=10, color=MUTED_HEX)
    ws_sum["A2"].fill = subtle_fill
    ws_sum["A2"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws_sum.row_dimensions[2].height = 20

    # KPI table
    ws_sum["A4"] = "Key Metrics"
    ws_sum["A4"].font = Font(name="Calibri", size=12, bold=True, color=BRAND_HEX)
    for i, kpi in enumerate(dataset.get("kpis") or [], start=5):
        c_lbl = ws_sum.cell(row=i, column=1, value=kpi["label"])
        c_val = ws_sum.cell(row=i, column=2, value=kpi["value"])
        c_lbl.font = Font(name="Calibri", size=10.5, bold=True, color=MUTED_HEX)
        c_val.font = Font(name="Calibri", size=12, bold=True, color=TEXT_HEX)
        c_lbl.fill = subtle_fill
        c_lbl.border = box_border
        c_val.border = box_border
        ws_sum.row_dimensions[i].height = 22

    # Stage breakdown table + native Excel BarChart
    by_stage = dataset.get("by_stage") or []
    if by_stage:
        start_row = max(11, 6 + len(dataset.get("kpis") or []))
        ws_sum.cell(row=start_row, column=1, value="Contracts by Stage").font = Font(
            name="Calibri", size=12, bold=True, color=BRAND_HEX
        )
        hdr_row = start_row + 1
        for col_i, h in enumerate(("Stage", "Count", "Total Value (INR)"), start=1):
            cell = ws_sum.cell(row=hdr_row, column=col_i, value=h)
            cell.font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
            cell.fill = brand_fill
            cell.border = box_border
            cell.alignment = Alignment(horizontal="right" if col_i > 1 else "left")

        for idx, b in enumerate(by_stage, start=hdr_row + 1):
            ws_sum.cell(row=idx, column=1, value=b["stage"]).border = box_border
            c_cnt = ws_sum.cell(row=idx, column=2, value=b["count"])
            c_cnt.border = box_border
            c_cnt.number_format = "#,##0"
            c_val = ws_sum.cell(row=idx, column=3, value=b["value"])
            c_val.border = box_border
            c_val.number_format = "₹#,##,##0.00"

        last_stage_row = hdr_row + len(by_stage)
        tot_row = last_stage_row + 1
        ws_sum.cell(row=tot_row, column=1, value="Total").font = Font(bold=True)
        ws_sum.cell(row=tot_row, column=1).border = box_border
        tc = ws_sum.cell(row=tot_row, column=2, value=f"=SUM(B{hdr_row+1}:B{last_stage_row})")
        tc.font = Font(bold=True)
        tc.border = box_border
        tc.number_format = "#,##0"
        tv = ws_sum.cell(row=tot_row, column=3, value=f"=SUM(C{hdr_row+1}:C{last_stage_row})")
        tv.font = Font(bold=True)
        tv.border = box_border
        tv.number_format = "₹#,##,##0.00"

        chart = BarChart()
        chart.type = "col"
        chart.title = "Contracts by Stage"
        chart.y_axis.title = "Contracts"
        data_ref = Reference(ws_sum, min_col=2, min_row=hdr_row, max_row=last_stage_row)
        cats_ref = Reference(ws_sum, min_col=1, min_row=hdr_row + 1, max_row=last_stage_row)
        chart.add_data(data_ref, titles_from_data=True)
        chart.set_categories(cats_ref)
        chart.legend = None
        chart.width = 14
        chart.height = 8.5
        if chart.series:
            chart.series[0].graphicalProperties.solidFill = BRAND_HEX
        ws_sum.add_chart(chart, f"E{hdr_row}")

    ws_sum.column_dimensions["A"].width = 28
    ws_sum.column_dimensions["B"].width = 16
    ws_sum.column_dimensions["C"].width = 22
    ws_sum.column_dimensions["D"].width = 6
    ws_sum.column_dimensions["E"].width = 24

    # Sheet 2: Full Styled Data Table
    ws_data = wb.create_sheet(title="Data")
    headers = dataset["headers"]
    col_types = dataset.get("col_types") or ["text"] * len(headers)
    rows = dataset["rows"]

    ws_data.append(headers)
    ws_data.row_dimensions[1].height = 24
    for col_idx in range(1, len(headers) + 1):
        cell = ws_data.cell(row=1, column=col_idx)
        cell.font = Font(name="Calibri", size=10.5, bold=True, color="FFFFFF")
        cell.fill = brand_fill
        cell.border = box_border
        ctype = col_types[col_idx - 1]
        cell.alignment = Alignment(
            horizontal="right" if ctype in ("number", "currency") else "left",
            vertical="center",
        )

    for r_idx, row in enumerate(rows, start=2):
        ws_data.append(row)
        for c_idx in range(1, len(headers) + 1):
            cell = ws_data.cell(row=r_idx, column=c_idx)
            cell.font = Font(name="Calibri", size=10, color=TEXT_HEX)
            cell.border = box_border
            if r_idx % 2 == 1:
                cell.fill = zebra_fill
            ctype = col_types[c_idx - 1]
            if ctype == "currency":
                cell.number_format = "₹#,##,##0.00"
                cell.alignment = Alignment(horizontal="right", vertical="center")
            elif ctype == "number":
                cell.number_format = "#,##0.##"
                cell.alignment = Alignment(horizontal="right", vertical="center")
            else:
                cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)

    # Dynamic totals row for numeric/currency columns
    if rows:
        tot_r = len(rows) + 2
        ws_data.cell(row=tot_r, column=1, value=f"Total ({len(rows)} rows)").font = Font(
            bold=True, color=BRAND_HEX
        )
        ws_data.cell(row=tot_r, column=1).fill = subtle_fill
        ws_data.cell(row=tot_r, column=1).border = box_border
        for c_idx in range(2, len(headers) + 1):
            cell = ws_data.cell(row=tot_r, column=c_idx)
            cell.fill = subtle_fill
            cell.border = box_border
            col_ltr = get_column_letter(c_idx)
            ctype = col_types[c_idx - 1]
            if ctype == "currency":
                cell.value = f"=SUM({col_ltr}2:{col_ltr}{len(rows)+1})"
                cell.font = Font(bold=True, color=TEXT_HEX)
                cell.number_format = "₹#,##,##0.00"
                cell.alignment = Alignment(horizontal="right")
            elif ctype == "number" and headers[c_idx - 1] not in (
                "Order",
                "Days Left",
                "Days Remaining",
            ):
                cell.value = f"=SUM({col_ltr}2:{col_ltr}{len(rows)+1})"
                cell.font = Font(bold=True, color=TEXT_HEX)
                cell.number_format = "#,##0.##"
                cell.alignment = Alignment(horizontal="right")

    # Auto-fit column widths and freeze header row + enable auto-filter
    for c_idx, h in enumerate(headers, start=1):
        max_len = max(
            [len(str(h))] + [len(str(r[c_idx - 1])) for r in rows[:100] if c_idx - 1 < len(r)]
        )
        ws_data.column_dimensions[get_column_letter(c_idx)].width = min(40, max(12, max_len + 4))

    ws_data.freeze_panes = "A2"
    ws_data.auto_filter.ref = f"A1:{get_column_letter(max(1, len(headers)))}{max(1, len(rows)+1)}"

    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def export_pdf_bytes(dataset: dict[str, Any], *, org_name: str = "Clausen") -> bytes:
    """Build a branded Landscape A4 executive PDF with KPIs, chart, and wrapped tables."""
    font_reg, font_bold = _ensure_pdf_fonts()
    buf = io.BytesIO()
    page_w, page_h = landscape(A4)

    def _draw_page_chrome(canvas, doc):
        canvas.saveState()
        # Subtle top accent bar
        canvas.setFillColor(colors.HexColor(f"#{BRAND_HEX}"))
        canvas.rect(0, page_h - 8, page_w, 8, fill=1, stroke=0)
        # Footer
        canvas.setFont(font_reg, 8)
        canvas.setFillColor(colors.HexColor(f"#{MUTED_HEX}"))
        canvas.drawString(
            doc.leftMargin,
            20,
            f"Clausen  ·  {org_name}  ·  {dataset['dataset_label']}  ·  Confidential",
        )
        canvas.drawRightString(
            page_w - doc.rightMargin,
            20,
            f"Page {doc.page}",
        )
        canvas.restoreState()

    doc = SimpleDocTemplate(
        buf,
        pagesize=landscape(A4),
        leftMargin=28,
        rightMargin=28,
        topMargin=28,
        bottomMargin=38,
        title=f"{org_name} — {dataset['dataset_label']}",
    )
    styles = getSampleStyleSheet()
    s_title = ParagraphStyle(
        "RepTitle",
        parent=styles["Heading1"],
        fontName=font_bold,
        fontSize=16,
        leading=20,
        textColor=colors.HexColor(f"#{TEXT_HEX}"),
        spaceAfter=3,
    )
    s_meta = ParagraphStyle(
        "RepMeta",
        parent=styles["Normal"],
        fontName=font_reg,
        fontSize=8.5,
        leading=12,
        textColor=colors.HexColor(f"#{MUTED_HEX}"),
        spaceAfter=10,
    )
    s_hdr = ParagraphStyle(
        "RepHdr",
        parent=styles["Normal"],
        fontName=font_bold,
        fontSize=7.5,
        leading=10,
        textColor=colors.white,
    )
    s_cell = ParagraphStyle(
        "RepCell",
        parent=styles["Normal"],
        fontName=font_reg,
        fontSize=7.2,
        leading=9.5,
        textColor=colors.HexColor(f"#{TEXT_HEX}"),
    )
    s_cell_r = ParagraphStyle("RepCellR", parent=s_cell, alignment=2)

    story: list[Any] = [
        Paragraph(f"{org_name} — {dataset['dataset_label']}", s_title),
        Paragraph(
            f"Generated {dataset['generated_at']}   |   Filters: {dataset['filters_summary']}",
            s_meta,
        ),
        HRFlowable(width="100%", thickness=0.75, color=colors.HexColor(f"#{BORDER_HEX}")),
        Spacer(1, 10),
    ]

    # KPI strip
    kpis = dataset.get("kpis") or []
    if kpis:
        usable_w = page_w - doc.leftMargin - doc.rightMargin
        kpi_cells = [
            [
                Paragraph(
                    f'<font size="7" color="#{MUTED_HEX}">{k["label"].upper()}</font><br/>'
                    f'<font size="12" color="#{TEXT_HEX}"><b>{k["value"]}</b></font>',
                    ParagraphStyle("Kpi", fontName=font_reg, leading=15),
                )
                for k in kpis[:6]
            ]
        ]
        kpi_tbl = Table(kpi_cells, colWidths=[usable_w / len(kpi_cells[0])] * len(kpi_cells[0]))
        kpi_tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor(f"#{SUBTLE_HEX}")),
                    ("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor(f"#{BORDER_HEX}")),
                    ("INNERGRID", (0, 0), (-1, -1), 0.6, colors.HexColor(f"#{BORDER_HEX}")),
                    ("LEFTPADDING", (0, 0), (-1, -1), 10),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 10),
                    ("TOPPADDING", (0, 0), (-1, -1), 8),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
                ]
            )
        )
        story.extend([kpi_tbl, Spacer(1, 12)])

    # Compact vector stage chart when available
    by_stage = dataset.get("by_stage") or []
    if by_stage and dataset["report_type"] in ("contracts_portfolio", "expiring_renewals"):
        d = Drawing(520, 115)
        d.add(
            String(
                0,
                100,
                "Contracts by Stage",
                fontName=font_bold,
                fontSize=9,
                fillColor=colors.HexColor(f"#{BRAND_HEX}"),
            )
        )
        bc = HorizontalBarChart()
        bc.x = 110
        bc.y = 12
        bc.height = 78
        bc.width = 360
        bc.data = [[b["count"] for b in by_stage]]
        bc.categoryAxis.categoryNames = [b["stage"] for b in by_stage]
        bc.categoryAxis.labels.fontName = font_reg
        bc.categoryAxis.labels.fontSize = 7.5
        bc.valueAxis.valueMin = 0
        bc.valueAxis.valueStep = max(1, (max(b["count"] for b in by_stage) + 3) // 4)
        bc.valueAxis.labels.fontName = font_reg
        bc.valueAxis.labels.fontSize = 7
        bc.bars[0].fillColor = colors.HexColor(f"#{BRAND_HEX}")
        d.add(bc)
        story.extend([d, Spacer(1, 10)])

    # Data table with repeating header row
    headers = dataset["headers"]
    col_types = dataset.get("col_types") or ["text"] * len(headers)
    rows = dataset["rows"]
    if not rows:
        story.append(Paragraph("No records matched the selected filters.", s_meta))
    else:
        table_data = [[Paragraph(str(h), s_hdr) for h in headers]]
        for r in rows:
            rendered = []
            for val, ctype in zip(r, col_types, strict=False):
                if ctype == "currency":
                    rendered.append(Paragraph(_fmt_inr(val), s_cell_r))
                elif ctype == "number":
                    rendered.append(Paragraph("" if val == "" else str(val), s_cell_r))
                else:
                    rendered.append(Paragraph("" if val is None else str(val), s_cell))
            table_data.append(rendered)

        usable_w = page_w - doc.leftMargin - doc.rightMargin
        col_w = usable_w / max(1, len(headers))
        tbl = Table(table_data, colWidths=[col_w] * len(headers), repeatRows=1)
        tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor(f"#{BRAND_HEX}")),
                    (
                        "ROWBACKGROUNDS",
                        (0, 1),
                        (-1, -1),
                        [colors.white, colors.HexColor(f"#{SUBTLE_HEX}")],
                    ),
                    ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor(f"#{BORDER_HEX}")),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 5),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 5),
                    ("TOPPADDING", (0, 0), (-1, -1), 5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ]
            )
        )
        story.append(tbl)

    doc.build(story, onFirstPage=_draw_page_chrome, onLaterPages=_draw_page_chrome)
    return buf.getvalue()
