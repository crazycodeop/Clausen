import uuid
from datetime import date, timedelta

import pytest
from httpx import AsyncClient

from tests.isolation.test_rbac_and_rls import _register_and_login


@pytest.mark.asyncio
async def test_full_enterprise_clm_lifecycle_workflow(api_client: AsyncClient) -> None:
    tok_a, org_a, _ = await _register_and_login(
        api_client, prefix="clm_a", org_name=f"CLM Org A {uuid.uuid4().hex[:6]}"
    )
    tok_b, org_b, _ = await _register_and_login(
        api_client, prefix="clm_b", org_name=f"CLM Org B {uuid.uuid4().hex[:6]}"
    )
    hdrs_a = {"Authorization": f"Bearer {tok_a}", "X-Organization-Id": org_a}
    hdrs_b = {"Authorization": f"Bearer {tok_b}", "X-Organization-Id": org_b}
    me_a = (
        await api_client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {tok_a}"})
    ).json()["user"]

    # Create internal party & external vendor
    cp_int = (
        await api_client.post(
            "/api/v1/counterparties",
            headers=hdrs_a,
            json={"legal_name": "Acme Internal LLC", "organization_type": "internal"},
        )
    ).json()
    cp_ext = (
        await api_client.post(
            "/api/v1/counterparties",
            headers=hdrs_a,
            json={"legal_name": "Globex Vendor Ltd", "organization_type": "vendor"},
        )
    ).json()

    # 1. Create contract with both internal and external parties
    c = (
        await api_client.post(
            "/api/v1/contracts",
            headers=hdrs_a,
            json={
                "title": "Enterprise SaaS Agreement",
                "contract_value": 250000,
                "currency": "USD",
                "parties": [
                    {
                        "counterparty_id": cp_int["id"],
                        "party_role": "internal",
                        "is_primary": False,
                    },
                    {"counterparty_id": cp_ext["id"], "party_role": "vendor", "is_primary": True},
                ],
            },
        )
    ).json()
    cid = c["id"]

    # 2. Request creation approval WITH lock_editing=True
    app_req = await api_client.post(
        f"/api/v1/contracts/{cid}/approvals",
        headers=hdrs_a,
        json={
            "title": "Creation Approval",
            "approval_stage": "creation",
            "lock_editing": True,
            "approval_mode": "single",
            "approver_user_ids": [me_a["id"]],
        },
    )
    assert app_req.status_code == 201, app_req.text
    req_id = app_req.json()["id"]

    # Editing contract is blocked while locked approval is pending
    locked_edit = await api_client.patch(
        f"/api/v1/contracts/{cid}",
        headers=hdrs_a,
        json={"title": "Should Fail While Locked"},
    )
    assert locked_edit.status_code == 422
    assert locked_edit.json()["error"]["code"] == "EDIT_LOCKED"

    # Approve creation request -> editing unlocks
    dec_ok = await api_client.post(
        f"/api/v1/approvals/{req_id}/decide",
        headers=hdrs_a,
        json={"decision": "approved", "comments": "Cleared for negotiation."},
    )
    assert dec_ok.status_code == 200
    unlocked_edit = await api_client.patch(
        f"/api/v1/contracts/{cid}",
        headers=hdrs_a,
        json={"title": "Enterprise SaaS Agreement v1"},
    )
    assert unlocked_edit.status_code == 200

    # 3. Log a clause deviation (liability cap)
    dev_res = await api_client.post(
        f"/api/v1/contracts/{cid}/deviations",
        headers=hdrs_a,
        json={
            "clause_title": "Limitation of Liability",
            "clause_reference": "Section 9.1",
            "standard_text": "12 months fees cap.",
            "proposed_text": "36 months fees cap.",
            "impact_summary": "Higher exposure for data breach.",
            "severity": "high",
            "assigned_approver_user_id": me_a["id"],
        },
    )
    assert dev_res.status_code == 201, dev_res.text
    dev_id = dev_res.json()["id"]

    # Tenant B cannot read Tenant A's clause deviations or followers
    assert (
        await api_client.get(f"/api/v1/contracts/{cid}/deviations", headers=hdrs_b)
    ).status_code == 404
    assert (
        await api_client.get(f"/api/v1/contracts/{cid}/followers", headers=hdrs_b)
    ).status_code == 404

    # 4. Upload a draft document so we can test signing guard
    doc_up = await api_client.post(
        "/api/v1/documents/upload-intent",
        headers=hdrs_a,
        json={
            "title": "SaaS Draft",
            "contract_id": cid,
            "filename": "saas.txt",
            "mime_type": "text/plain",
            "file_size_bytes": 12,
            "sha256_checksum": "a" * 64,
        },
    )
    assert doc_up.status_code == 201, doc_up.text
    ver_id = doc_up.json()["version_id"]
    doc_id = doc_up.json()["document_id"]

    # Update draft stage
    stage_res = await api_client.patch(
        f"/api/v1/documents/{doc_id}/versions/{ver_id}/stage?draft_stage=negotiated",
        headers=hdrs_a,
    )
    assert stage_res.status_code == 200
    assert stage_res.json()["draft_stage"] == "negotiated"

    # Signing is BLOCKED while clause deviation is pending_approval
    blocked_sig = await api_client.post(
        "/api/v1/signatures/requests",
        headers=hdrs_a,
        json={
            "contract_id": cid,
            "document_version_id": ver_id,
            "title": "SaaS Signing",
            "participants": [
                {"name": "Vendor Signer", "email": "vendor@example.com", "role": "signer"}
            ],
        },
    )
    assert blocked_sig.status_code == 422
    assert blocked_sig.json()["error"]["code"] == "APPROVAL_REQUIRED"

    # Rejecting deviation without remarks returns 422
    bad_dev_dec = await api_client.post(
        f"/api/v1/contracts/{cid}/deviations/{dev_id}/decide",
        headers=hdrs_a,
        json={"decision": "rejected", "remarks": ""},
    )
    assert bad_dev_dec.status_code == 422

    # Approve deviation with remarks
    ok_dev = await api_client.post(
        f"/api/v1/contracts/{cid}/deviations/{dev_id}/decide",
        headers=hdrs_a,
        json={"decision": "approved", "remarks": "Accepted with insurance rider."},
    )
    assert ok_dev.status_code == 200

    # Now signing succeeds & reminder sends cleanly
    sig_res = await api_client.post(
        "/api/v1/signatures/requests",
        headers=hdrs_a,
        json={
            "contract_id": cid,
            "document_version_id": ver_id,
            "title": "SaaS Signing",
            "participants": [
                {"name": "Vendor Signer", "email": "vendor@example.com", "role": "signer"}
            ],
        },
    )
    assert sig_res.status_code == 201, sig_res.text
    sig_id = sig_res.json()["id"]
    rem_res = await api_client.post(f"/api/v1/signatures/requests/{sig_id}/remind", headers=hdrs_a)
    assert rem_res.status_code == 200
    assert rem_res.json()["count"] == 1

    # 5. Followers, tasks, obligations, renewal schedule -> appear in centralized /todo
    assert (
        await api_client.post(
            f"/api/v1/contracts/{cid}/followers",
            headers=hdrs_a,
            json={"user_id": me_a["id"]},
        )
    ).status_code == 201
    assert (
        await api_client.post(
            f"/api/v1/contracts/{cid}/action-items",
            headers=hdrs_a,
            json={"title": "Confirm SOC2 report", "assigned_to_user_id": me_a["id"]},
        )
    ).status_code == 201
    assert (
        await api_client.post(
            f"/api/v1/contracts/{cid}/obligations",
            headers=hdrs_a,
            json={
                "title": "Quarterly SLA review",
                "due_date": (date.today() + timedelta(days=10)).isoformat(),
                "assigned_to_user_id": me_a["id"],
            },
        )
    ).status_code == 201
    todo = (await api_client.get("/api/v1/todo", headers=hdrs_a)).json()
    assert todo["counts"]["tasks"] >= 1
    assert todo["counts"]["obligations"] >= 1

    # 6. Structured amendment + renewal + relationships
    amend = await api_client.post(
        f"/api/v1/contracts/{cid}/amend",
        headers=hdrs_a,
        json={"title": "SaaS Amendment 1", "new_contract_value": 275000, "reason": "Add seats"},
    )
    assert amend.status_code == 201
    rels = (await api_client.get(f"/api/v1/contracts/{cid}/relationships", headers=hdrs_a)).json()
    assert any(r["relationship_type"] == "amendment" for r in rels)

    # 7. Structured termination records date & reason
    term_date = date.today().isoformat()
    term = await api_client.post(
        f"/api/v1/contracts/{cid}/terminate",
        headers=hdrs_a,
        json={"termination_date": term_date, "reason": "Replaced by enterprise master"},
    )
    assert term.status_code == 200
    assert term.json()["termination_date"] == term_date
    assert term.json()["termination_reason"] == "Replaced by enterprise master"

    # 8. Timeline captures clause deviations, followers, reminders & approvals
    tl = (await api_client.get(f"/api/v1/contracts/{cid}/timeline", headers=hdrs_a)).json()
    actions = {e["action"] for e in tl}
    assert "clause.deviation.created" in actions
    assert "clause.deviation.approved" in actions
    assert "contract.follower.added" in actions
    assert "signature.reminded" in actions

    # 9. Analytics dashboard excludes internal party from top_counterparties & returns workload
    dash = (await api_client.get("/api/v1/analytics/dashboard", headers=hdrs_a)).json()
    cp_names = {r["counterparty_name"] for r in dash["top_counterparties"]}
    assert "Globex Vendor Ltd" in cp_names
    assert "Acme Internal LLC" not in cp_names
    assert len(dash["team_workload"]) >= 1
