import uuid

import pytest
from httpx import AsyncClient

from app.core.database import async_session_factory
from app.modules.organizations.models import OrganizationMembership
from tests.isolation.test_rbac_and_rls import _register_and_login


@pytest.mark.asyncio
async def test_executive_role_and_round_trip_approvals_with_remarks(
    api_client: AsyncClient,
) -> None:
    owner_tok, org_id, _ = await _register_and_login(
        api_client, prefix="rt_owner", org_name=f"RoundTrip Org {uuid.uuid4().hex[:6]}"
    )
    owner_hdrs = {"Authorization": f"Bearer {owner_tok}", "X-Organization-Id": org_id}

    # Check Executive role preset exists with restrained permissions
    roles_res = await api_client.get("/api/v1/rbac/roles", headers=owner_hdrs)
    assert roles_res.status_code == 200
    roles = {r["slug"]: r for r in roles_res.json()}
    assert "executive" in roles
    exec_perms = set(roles["executive"]["permission_codes"])
    assert "workflows:approval:decide" in exec_perms
    assert "contracts:contract:read" in exec_perms
    assert "documents:document:read" in exec_perms
    assert "rbac:role:manage" not in exec_perms
    assert "templates:template:write" not in exec_perms
    assert "integrations:integration:manage" not in exec_perms

    # Register Legal Reviewer and CFO users, invite into the org, assign roles & designations
    legal_tok, _, _ = await _register_and_login(
        api_client, prefix="rt_legal", org_name=f"Unused A {uuid.uuid4().hex[:6]}"
    )
    cfo_tok, _, _ = await _register_and_login(
        api_client, prefix="rt_cfo", org_name=f"Unused B {uuid.uuid4().hex[:6]}"
    )
    legal_me = (
        await api_client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {legal_tok}"})
    ).json()["user"]
    cfo_me = (
        await api_client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {cfo_tok}"})
    ).json()["user"]

    # Add active memberships directly in DB so we don't depend on SMTP token parsing
    async with async_session_factory() as db:
        legal_m = OrganizationMembership(
            organization_id=uuid.UUID(org_id),
            user_id=uuid.UUID(legal_me["id"]),
            status="active",
            is_owner=False,
            job_title="General Counsel",
        )
        cfo_m = OrganizationMembership(
            organization_id=uuid.UUID(org_id),
            user_id=uuid.UUID(cfo_me["id"]),
            status="active",
            is_owner=False,
            job_title="CFO",
        )
        db.add_all([legal_m, cfo_m])
        await db.commit()
        legal_mid, cfo_mid = str(legal_m.id), str(cfo_m.id)

    # Assign Legal Reviewer role and Executive role via API
    r1 = await api_client.post(
        "/api/v1/rbac/assignments",
        headers=owner_hdrs,
        json={"membership_id": legal_mid, "role_id": roles["legal_reviewer"]["id"]},
    )
    assert r1.status_code == 201, r1.text
    r2 = await api_client.post(
        "/api/v1/rbac/assignments",
        headers=owner_hdrs,
        json={"membership_id": cfo_mid, "role_id": roles["executive"]["id"]},
    )
    assert r2.status_code == 201, r2.text

    # Verify designation updated via PATCH endpoint
    patch_m = await api_client.patch(
        f"/api/v1/organizations/current/members/{cfo_mid}",
        headers=owner_hdrs,
        json={"job_title": "Chief Financial Officer"},
    )
    assert patch_m.status_code == 200
    assert patch_m.json()["job_title"] == "Chief Financial Officer"

    legal_hdrs = {"Authorization": f"Bearer {legal_tok}", "X-Organization-Id": org_id}
    cfo_hdrs = {"Authorization": f"Bearer {cfo_tok}", "X-Organization-Id": org_id}

    # CFO cannot manage RBAC or write templates
    assert (
        await api_client.post(
            "/api/v1/rbac/roles", headers=cfo_hdrs, json={"name": "Nope", "permission_codes": []}
        )
    ).status_code == 403

    # Create a contract as owner
    c_res = await api_client.post(
        "/api/v1/contracts",
        headers=owner_hdrs,
        json={"title": "Annual Cloud MSA", "contract_value": 120000, "currency": "USD"},
    )
    assert c_res.status_code == 201, c_res.text
    contract_id = c_res.json()["id"]

    # Round 1: Owner requests sequential approval (Legal -> CFO)
    req1 = await api_client.post(
        f"/api/v1/contracts/{contract_id}/approvals",
        headers=owner_hdrs,
        json={
            "title": "Legal & Finance Signoff",
            "approval_mode": "sequential",
            "approver_user_ids": [legal_me["id"], cfo_me["id"]],
        },
    )
    assert req1.status_code == 201, req1.text
    req1_id = req1.json()["id"]

    # Legal sees it as their turn; CFO sees waiting on prior step
    legal_inbox = (await api_client.get("/api/v1/approvals/inbox", headers=legal_hdrs)).json()
    cfo_inbox = (await api_client.get("/api/v1/approvals/inbox", headers=cfo_hdrs)).json()
    assert any(i["approval_request_id"] == req1_id and i["is_my_turn"] for i in legal_inbox)
    assert any(i["approval_request_id"] == req1_id and not i["is_my_turn"] for i in cfo_inbox)

    # Remarks are required for revision_requested and rejected
    bad_rev = await api_client.post(
        f"/api/v1/approvals/{req1_id}/decide",
        headers=legal_hdrs,
        json={"decision": "revision_requested", "comments": "   "},
    )
    assert bad_rev.status_code == 422
    assert bad_rev.json()["error"]["code"] == "REMARKS_REQUIRED"

    # Legal requests revisions with concrete remark
    rev_ok = await api_client.post(
        f"/api/v1/approvals/{req1_id}/decide",
        headers=legal_hdrs,
        json={
            "decision": "revision_requested",
            "comments": "Cap indemnity at 12 months of fees.",
        },
    )
    assert rev_ok.status_code == 200
    assert rev_ok.json()["status"] == "revision_requested"

    # Round 2: Owner resubmits after revising
    req2 = await api_client.post(
        f"/api/v1/contracts/{contract_id}/approvals",
        headers=owner_hdrs,
        json={
            "title": "Legal & Finance Signoff",
            "approval_mode": "sequential",
            "approver_user_ids": [legal_me["id"], cfo_me["id"]],
        },
    )
    assert req2.status_code == 201
    req2_id = req2.json()["id"]

    # Legal approves -> CFO gets turn -> CFO approves
    assert (
        await api_client.post(
            f"/api/v1/approvals/{req2_id}/decide",
            headers=legal_hdrs,
            json={"decision": "approved", "comments": "Indemnity clause looks good now."},
        )
    ).status_code == 200

    cfo_inbox_2 = (await api_client.get("/api/v1/approvals/inbox", headers=cfo_hdrs)).json()
    assert any(i["approval_request_id"] == req2_id and i["is_my_turn"] for i in cfo_inbox_2)

    assert (
        await api_client.post(
            f"/api/v1/approvals/{req2_id}/decide",
            headers=cfo_hdrs,
            json={"decision": "approved", "comments": "Budget approved for FY27."},
        )
    ).status_code == 200

    # Verify multi-round history endpoint returns both rounds with designations & remarks
    rounds_res = await api_client.get(
        f"/api/v1/contracts/{contract_id}/approvals", headers=owner_hdrs
    )
    assert rounds_res.status_code == 200
    rounds = rounds_res.json()
    assert len(rounds) == 2
    assert rounds[0]["round_number"] == 2
    assert rounds[0]["status"] == "approved"
    assert rounds[0]["decisions"][1]["approver_job_title"] == "Chief Financial Officer"
    assert rounds[0]["decisions"][1]["comments"] == "Budget approved for FY27."
    assert rounds[1]["round_number"] == 1
    assert rounds[1]["status"] == "revision_requested"
    assert rounds[1]["decisions"][0]["approver_job_title"] == "General Counsel"
    assert rounds[1]["decisions"][0]["comments"] == "Cap indemnity at 12 months of fees."

    # Verify timeline includes approval audit events with remarks
    tl_res = await api_client.get(f"/api/v1/contracts/{contract_id}/timeline", headers=owner_hdrs)
    assert tl_res.status_code == 200
    tl = tl_res.json()
    actions = {e["action"] for e in tl}
    assert "approval.requested" in actions
    assert "approval.revision_requested" in actions
    assert "approval.approved" in actions
    comments_logged = {e["metadata"].get("comments") for e in tl}
    assert "Cap indemnity at 12 months of fees." in comments_logged
    assert "Budget approved for FY27." in comments_logged
