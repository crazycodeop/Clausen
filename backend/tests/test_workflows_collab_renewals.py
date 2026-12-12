import secrets
from datetime import UTC, date, datetime, timedelta

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from tests.isolation.test_rbac_and_rls import _register_and_login


async def test_workflow_graph_validation_conditional_approval_and_execution(
    api_client: httpx.AsyncClient,
):
    owner_token, org_id, _ = await _register_and_login(
        api_client, prefix="wfowner", org_name=f"Workflow Org {secrets.token_hex(3)}"
    )
    approver_token, _, approver_email = await _register_and_login(api_client, prefix="wfapprover")
    owner_headers = {"Authorization": f"Bearer {owner_token}", "X-Organization-Id": org_id}

    # Invite approver as Legal Reviewer
    roles = (await api_client.get("/api/v1/rbac/roles", headers=owner_headers)).json()
    reviewer_role = next(r for r in roles if r["slug"] == "legal_reviewer")
    inv = await api_client.post(
        "/api/v1/organizations/current/invitations",
        headers=owner_headers,
        json={"email": approver_email, "role_ids": [reviewer_role["id"]]},
    )
    assert inv.status_code == 201
    from tests.test_auth_and_orgs import _fetch_mailpit_token

    inv_tok = await _fetch_mailpit_token(approver_email)
    await api_client.post(
        "/api/v1/invitations/accept",
        headers={"Authorization": f"Bearer {approver_token}"},
        json={"token": inv_tok},
    )
    approver_id = (
        await api_client.get(
            "/api/v1/auth/me", headers={"Authorization": f"Bearer {approver_token}"}
        )
    ).json()["user"]["id"]
    approver_headers = {"Authorization": f"Bearer {approver_token}", "X-Organization-Id": org_id}

    # 1. Create workflow + attempt invalid publish (condition missing 'false' branch)
    wf = (
        await api_client.post(
            "/api/v1/workflows",
            headers=owner_headers,
            json={"name": "High-Value Approval Flow", "trigger_type": "manual"},
        )
    ).json()
    wf_id = wf["id"]

    await api_client.put(
        f"/api/v1/workflows/{wf_id}/draft-graph",
        headers=owner_headers,
        json={
            "nodes": [
                {"node_key": "t1", "node_type": "trigger", "label": "Start"},
                {
                    "node_key": "c1",
                    "node_type": "condition",
                    "label": "Value > 10k",
                    "config": {
                        "rules": [{"field": "contract_value", "operator": "gt", "value": 10000}],
                        "logic": "AND",
                    },
                },
                {"node_key": "e1", "node_type": "end", "label": "End"},
            ],
            "edges": [
                {"source_key": "t1", "target_key": "c1", "condition_branch": "default"},
                {"source_key": "c1", "target_key": "e1", "condition_branch": "true"},
            ],
        },
    )
    bad_pub = await api_client.post(f"/api/v1/workflows/{wf_id}/publish", headers=owner_headers)
    assert bad_pub.status_code == 422

    # 2. Save valid graph: trigger -> condition -> approval -> action(set_status=active) -> end
    await api_client.put(
        f"/api/v1/workflows/{wf_id}/draft-graph",
        headers=owner_headers,
        json={
            "nodes": [
                {"node_key": "t1", "node_type": "trigger", "label": "Start"},
                {
                    "node_key": "c1",
                    "node_type": "condition",
                    "label": "Value > 10k",
                    "config": {
                        "rules": [{"field": "contract_value", "operator": "gt", "value": 10000}],
                        "logic": "AND",
                    },
                },
                {
                    "node_key": "a1",
                    "node_type": "approval",
                    "label": "Legal Review Gate",
                    "config": {
                        "mode": "sequential",
                        "assignees": [{"type": "user", "id": approver_id}],
                    },
                },
                {
                    "node_key": "act1",
                    "node_type": "action",
                    "label": "Activate Contract",
                    "config": {"action_type": "set_status", "params": {"status_slug": "active"}},
                },
                {"node_key": "e1", "node_type": "end", "label": "Done"},
            ],
            "edges": [
                {"source_key": "t1", "target_key": "c1", "condition_branch": "default"},
                {"source_key": "c1", "target_key": "a1", "condition_branch": "true"},
                {"source_key": "c1", "target_key": "e1", "condition_branch": "false"},
                {"source_key": "a1", "target_key": "act1", "condition_branch": "approved"},
                {"source_key": "a1", "target_key": "e1", "condition_branch": "rejected"},
                {"source_key": "act1", "target_key": "e1", "condition_branch": "default"},
            ],
        },
    )
    pub = await api_client.post(f"/api/v1/workflows/{wf_id}/publish", headers=owner_headers)
    assert pub.status_code == 200

    # 3. Create high-value contract and start workflow -> pauses at waiting_approval
    contract = (
        await api_client.post(
            "/api/v1/contracts",
            headers=owner_headers,
            json={"title": "High Value Deal", "contract_value": 50000},
        )
    ).json()
    inst = (
        await api_client.post(
            f"/api/v1/contracts/{contract['id']}/workflows/start?workflow_id={wf_id}",
            headers=owner_headers,
        )
    ).json()
    assert inst["status"] == "waiting_approval"

    # 4. Approver sees task in inbox and approves -> workflow completes and sets contract Active!
    inbox = (await api_client.get("/api/v1/approvals/inbox", headers=approver_headers)).json()
    assert len(inbox) == 1
    req_id = inbox[0]["approval_request_id"]

    dec = await api_client.post(
        f"/api/v1/approvals/{req_id}/decide",
        headers=approver_headers,
        json={"decision": "approved", "comments": "Looks good"},
    )
    assert dec.status_code == 200
    assert dec.json()["status"] == "approved"

    inst_after = (
        await api_client.get(f"/api/v1/workflow-instances/{inst['id']}", headers=owner_headers)
    ).json()
    assert inst_after["status"] == "completed"

    c_after = (
        await api_client.get(f"/api/v1/contracts/{contract['id']}", headers=owner_headers)
    ).json()
    assert c_after["status_name"] == "Active"


async def test_collaboration_renewals_obligations_and_idempotent_drain(
    api_client: httpx.AsyncClient,
):
    token_a, org_a_id, _ = await _register_and_login(
        api_client, prefix="colla", org_name=f"Collab Org {secrets.token_hex(3)}"
    )
    token_b, org_b_id, _ = await _register_and_login(
        api_client, prefix="collb", org_name=f"Other Org {secrets.token_hex(3)}"
    )
    headers_a = {"Authorization": f"Bearer {token_a}", "X-Organization-Id": org_a_id}
    headers_b = {"Authorization": f"Bearer {token_b}", "X-Organization-Id": org_b_id}

    me = (
        await api_client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token_a}"})
    ).json()
    user_id = me["user"]["id"]

    contract = (
        await api_client.post(
            "/api/v1/contracts",
            headers=headers_a,
            json={"title": "Annual Hosting Contract"},
        )
    ).json()
    cid = contract["id"]

    # 1. Comment with @mention -> creates notification
    comment = await api_client.post(
        f"/api/v1/contracts/{cid}/comments",
        headers=headers_a,
        json={"body": "Please review indemnification", "mentions": [user_id]},
    )
    assert comment.status_code == 201
    notifs = (await api_client.get("/api/v1/notifications", headers=headers_a)).json()
    assert notifs["unread_count"] >= 1

    # 2. Action item
    ai = await api_client.post(
        f"/api/v1/contracts/{cid}/action-items",
        headers=headers_a,
        json={"title": "Confirm SOC2 report", "assigned_to_user_id": user_id},
    )
    assert ai.status_code == 201

    # 3. External collaboration link -> public GET & POST comment -> revoke -> 404
    ext = (
        await api_client.post(
            f"/api/v1/contracts/{cid}/external-links",
            headers=headers_a,
            json={
                "recipient_email": "counsel@vendor.example.com",
                "recipient_name": "Vendor Counsel",
            },
        )
    ).json()
    ext_token = ext["token"]
    ext_view = await api_client.get(f"/api/v1/external-review/{ext_token}")
    assert ext_view.status_code == 200
    ext_comment = await api_client.post(
        f"/api/v1/external-review/{ext_token}/comments",
        json={"body": "Vendor accepts Section 4."},
    )
    assert ext_comment.status_code == 201

    await api_client.delete(
        f"/api/v1/contracts/{cid}/external-links/{ext['id']}", headers=headers_a
    )
    assert (await api_client.get(f"/api/v1/external-review/{ext_token}")).status_code == 404

    # 4. Renewal schedule + idempotent drain sweep
    upcoming = (datetime.now(UTC).date() + timedelta(days=5)).isoformat()
    ren = await api_client.put(
        f"/api/v1/contracts/{cid}/renewal-schedule",
        headers=headers_a,
        json={
            "renewal_type": "auto",
            "next_renewal_date": upcoming,
            "notice_deadline_date": upcoming,
            "reminder_days_before": [30, 7],
        },
    )
    assert ren.status_code == 200

    drain1 = await api_client.post(
        "/api/v1/internal/jobs/drain",
        headers={"X-Internal-Cron-Secret": settings.internal_cron_secret},
    )
    assert drain1.status_code == 200
    assert drain1.json()["renewals_notified"] >= 2

    # Running drain again must NOT duplicate reminders for the same thresholds!
    drain2 = await api_client.post(
        "/api/v1/internal/jobs/drain",
        headers={"X-Internal-Cron-Secret": settings.internal_cron_secret},
    )
    assert drain2.status_code == 200
    assert drain2.json()["renewals_notified"] == 0

    # 5. Obligation creation & completion
    obl = (
        await api_client.post(
            f"/api/v1/contracts/{cid}/obligations",
            headers=headers_a,
            json={"title": "Deliver annual certificate", "due_date": date.today().isoformat()},
        )
    ).json()
    comp = await api_client.post(
        f"/api/v1/obligations/{obl['id']}/complete",
        headers=headers_a,
        json={"notes": "Uploaded"},
    )
    assert comp.status_code == 200
    assert comp.json()["status"] == "completed"

    # Cross-tenant check & RLS check
    assert (
        await api_client.get(f"/api/v1/contracts/{cid}/comments", headers=headers_b)
    ).status_code == 404

    app_engine = create_async_engine(
        "postgresql+psycopg://clm_app_user:clm_app_dev_password@postgres:5432/clm_db"
    )
    try:
        async with app_engine.begin() as conn:
            await conn.execute(
                text("SELECT set_config('app.current_organization_id', :org_id, true)"),
                {"org_id": org_b_id},
            )
            assert (
                await conn.execute(
                    text("SELECT id FROM obligations WHERE id = :oid"), {"oid": obl["id"]}
                )
            ).scalars().all() == []
    finally:
        await app_engine.dispose()
