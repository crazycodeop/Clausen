import secrets
from datetime import date, timedelta

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from tests.isolation.test_rbac_and_rls import _register_and_login


async def test_unified_search_analytics_exports_audit_logs_and_rls(
    api_client: httpx.AsyncClient,
):
    token_a, org_a_id, _ = await _register_and_login(
        api_client, prefix="phase12a", org_name=f"Reports Org A {secrets.token_hex(3)}"
    )
    token_b, org_b_id, _ = await _register_and_login(
        api_client, prefix="phase12b", org_name=f"Reports Org B {secrets.token_hex(3)}"
    )
    headers_a = {"Authorization": f"Bearer {token_a}", "X-Organization-Id": org_a_id}
    headers_b = {"Authorization": f"Bearer {token_b}", "X-Organization-Id": org_b_id}

    # Seed counterparty + contract expiring in 10 days + obligation
    cp = (
        await api_client.post(
            "/api/v1/counterparties",
            headers=headers_a,
            json={"legal_name": "Meridian Cloud Corp", "organization_type": "vendor"},
        )
    ).json()

    expiry = (date.today() + timedelta(days=10)).isoformat()
    c_resp = await api_client.post(
        "/api/v1/contracts",
        headers=headers_a,
        json={
            "title": "Meridian Annual Platform SLA",
            "contract_value": 85000,
            "expiry_date": expiry,
            "parties": [{"counterparty_id": cp["id"], "party_role": "vendor", "is_primary": True}],
        },
    )
    assert c_resp.status_code == 201
    cid = c_resp.json()["id"]

    obl = await api_client.post(
        f"/api/v1/contracts/{cid}/obligations",
        headers=headers_a,
        json={"title": "Quarterly SOC2 Report", "due_date": expiry},
    )
    assert obl.status_code == 201

    # 1. Unified Search (strict tenant isolation)
    srch_a = await api_client.get("/api/v1/search?q=Meridian", headers=headers_a)
    assert srch_a.status_code == 200, srch_a.text
    assert len(srch_a.json()["contracts"]) == 1
    assert len(srch_a.json()["counterparties"]) == 1

    srch_b = await api_client.get("/api/v1/search?q=Meridian", headers=headers_b)
    assert srch_b.status_code == 200
    assert srch_b.json()["contracts"] == []
    assert srch_b.json()["counterparties"] == []

    # 2. Analytics Dashboard
    dash = await api_client.get("/api/v1/analytics/dashboard", headers=headers_a)
    assert dash.status_code == 200, dash.text
    dash_data = dash.json()
    assert dash_data["summary"]["total_contracts"] == 1
    assert dash_data["summary"]["total_portfolio_value"] == 85000.0
    assert dash_data["summary"]["expiring_30d"] == 1
    assert dash_data["summary"]["open_obligations"] == 1
    assert dash_data["top_counterparties"][0]["counterparty_name"] == "Meridian Cloud Corp"

    # 3. Saved Filters + CSV & PDF Report Exports
    sf = await api_client.post(
        "/api/v1/reports/saved-filters",
        headers=headers_a,
        json={"name": "Q4 Renewals", "entity_type": "contract", "filter_definition": {"q": "SLA"}},
    )
    assert sf.status_code == 201
    sf_id = sf.json()["id"]

    exp_csv = await api_client.post(
        "/api/v1/reports/export",
        headers=headers_a,
        json={"report_type": "contracts_portfolio", "export_format": "csv"},
    )
    assert exp_csv.status_code == 201, exp_csv.text
    assert exp_csv.json()["download_url"]
    exp_id = exp_csv.json()["id"]

    exp_pdf = await api_client.post(
        "/api/v1/reports/export",
        headers=headers_a,
        json={"report_type": "obligations_tracker", "export_format": "pdf"},
    )
    assert exp_pdf.status_code == 201, exp_pdf.text
    assert exp_pdf.json()["export_format"] == "pdf"

    # 4. Audit Logs
    logs_resp = await api_client.get("/api/v1/audit-logs", headers=headers_a)
    assert logs_resp.status_code == 200
    assert logs_resp.json()["total"] >= 1

    # 5. Cross-tenant HTTP + DB RLS isolation
    assert (
        await api_client.get(f"/api/v1/reports/exports/{exp_id}", headers=headers_b)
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
                    text("SELECT id FROM saved_filters WHERE id = :fid"), {"fid": sf_id}
                )
            ).scalars().all() == []
            assert (
                await conn.execute(
                    text("SELECT id FROM report_exports WHERE id = :eid"), {"eid": exp_id}
                )
            ).scalars().all() == []
    finally:
        await app_engine.dispose()
