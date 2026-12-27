import secrets

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from tests.isolation.test_rbac_and_rls import _register_and_login


async def test_counterparty_crm_duplicates_contacts_and_hierarchy(api_client: httpx.AsyncClient):
    token, org_id, _ = await _register_and_login(
        api_client, prefix="cpcrm", org_name=f"CRM Corp {secrets.token_hex(3)}"
    )
    headers = {"Authorization": f"Bearer {token}", "X-Organization-Id": org_id}

    parent = await api_client.post(
        "/api/v1/counterparties",
        headers=headers,
        json={
            "legal_name": "Apex Cloud Holdings Inc",
            "gstin": "27AABCA1234D1Z5",
            "pan": "AABCA1234D",
            "country_code": "IN",
        },
    )
    assert parent.status_code == 201, parent.text
    parent_id = parent.json()["id"]

    # Duplicate check triggered on matching GSTIN / fuzzy name
    dup = await api_client.post(
        "/api/v1/counterparties",
        headers=headers,
        json={
            "legal_name": "Apex Cloud Holdings Pvt Ltd",
            "gstin": "27AABCA1234D1Z5",
        },
    )
    assert dup.status_code == 409
    assert dup.json()["error"]["code"] == "DUPLICATE_COUNTERPARTY_DETECTED"

    # Override duplicate warning to create subsidiary
    sub = await api_client.post(
        "/api/v1/counterparties",
        headers=headers,
        json={
            "legal_name": "Apex Cloud India Subsidiary",
            "parent_counterparty_id": parent_id,
            "organization_type": "vendor",
            "ignore_duplicate_warning": True,
        },
    )
    assert sub.status_code == 201
    sub_id = sub.json()["id"]

    # Add multiple contacts (primary + signatory)
    c1 = await api_client.post(
        f"/api/v1/counterparties/{sub_id}/contacts",
        headers=headers,
        json={
            "full_name": "Rohan Kapoor",
            "email": "rohan@apexcloud.example.com",
            "phone": "+919876500001",
            "contact_type": "business",
            "is_primary": True,
        },
    )
    c2 = await api_client.post(
        f"/api/v1/counterparties/{sub_id}/contacts",
        headers=headers,
        json={
            "full_name": "Meera Nair",
            "email": "meera@apexcloud.example.com",
            "phone": "+919876500002",
            "contact_type": "signatory",
            "is_authorized_signatory": True,
        },
    )
    assert c1.status_code == 201 and c2.status_code == 201

    # Duplicate email and mobile checks
    dup_email = await api_client.post(
        f"/api/v1/counterparties/{sub_id}/contacts",
        headers=headers,
        json={
            "full_name": "Rohan Copy",
            "email": "ROHAN@apexcloud.example.com",
            "phone": "+919876500099",
        },
    )
    assert dup_email.status_code == 409
    dup_phone = await api_client.post(
        f"/api/v1/counterparties/{sub_id}/contacts",
        headers=headers,
        json={
            "full_name": "Phone Copy",
            "email": "unique@apexcloud.example.com",
            "phone": "+91 98765-00001",
        },
    )
    assert dup_phone.status_code == 409

    contacts = await api_client.get(f"/api/v1/counterparties/{sub_id}/contacts", headers=headers)
    assert len(contacts.json()) == 2


async def test_contracts_flexible_and_strict_lifecycle_and_rls(api_client: httpx.AsyncClient):
    token_a, org_a_id, _ = await _register_and_login(
        api_client, prefix="cona", org_name=f"Contract Org A {secrets.token_hex(3)}"
    )
    token_b, org_b_id, _ = await _register_and_login(
        api_client, prefix="conb", org_name=f"Contract Org B {secrets.token_hex(3)}"
    )
    headers_a = {"Authorization": f"Bearer {token_a}", "X-Organization-Id": org_a_id}
    headers_b = {"Authorization": f"Bearer {token_b}", "X-Organization-Id": org_b_id}

    cp_a = await api_client.post(
        "/api/v1/counterparties",
        headers=headers_a,
        json={"legal_name": "Vendor Alpha LLC"},
    )
    cp_a_id = cp_a.json()["id"]

    cp_b = await api_client.post(
        "/api/v1/counterparties",
        headers=headers_b,
        json={"legal_name": "Vendor Beta LLC"},
    )
    cp_b_id = cp_b.json()["id"]

    # Cross-tenant guard: Org A cannot link Org B counterparty to a contract
    bad_link = await api_client.post(
        "/api/v1/contracts",
        headers=headers_a,
        json={
            "title": "Cross-Tenant Leak Test",
            "parties": [{"counterparty_id": cp_b_id, "party_role": "vendor"}],
        },
    )
    assert bad_link.status_code == 404

    # Create contract in Org A
    created = await api_client.post(
        "/api/v1/contracts",
        headers=headers_a,
        json={
            "title": "Enterprise SaaS Master Agreement",
            "contract_value": 120000,
            "currency": "USD",
            "parties": [{"counterparty_id": cp_a_id, "party_role": "vendor", "is_primary": True}],
            "tags": ["saas", "enterprise"],
        },
    )
    assert created.status_code == 201, created.text
    contract = created.json()
    contract_id = contract["id"]
    assert contract["contract_number"].startswith("CON-")
    assert contract["status_name"] == "Draft"

    # Fetch statuses for Org A
    statuses = (await api_client.get("/api/v1/contracts/statuses", headers=headers_a)).json()
    by_slug = {s["slug"]: s for s in statuses}

    # Permissive forward & backward transitions: Draft -> Negotiation -> Draft -> Active -> Reopened
    for target_slug, reason in [
        ("negotiation", "Sent redlines"),
        ("draft", "Returned to draft for scope adjustment"),
        ("active", "Executed by both parties"),
        ("reopened", "Reopened for addendum review"),
    ]:
        tr = await api_client.post(
            f"/api/v1/contracts/{contract_id}/transition",
            headers=headers_a,
            json={"target_status_id": by_slug[target_slug]["id"], "reason": reason},
        )
        assert tr.status_code == 200, tr.text
        assert (
            tr.json()["status_slug" if "status_slug" in tr.json() else "status_name"]
            == (by_slug[target_slug]["name"])
        )

    history = (
        await api_client.get(f"/api/v1/contracts/{contract_id}/status-history", headers=headers_a)
    ).json()
    assert len(history) == 5  # initial + 4 transitions

    # Enable strict explicit transitions on 'reopened' allowing only -> 'active' with reason
    patch_st = await api_client.patch(
        f"/api/v1/contracts/statuses/{by_slug['reopened']['id']}",
        headers=headers_a,
        json={"enforce_explicit_transitions": True},
    )
    assert patch_st.status_code == 200
    put_rules = await api_client.put(
        "/api/v1/contracts/transitions",
        headers=headers_a,
        json=[
            {
                "from_status_id": by_slug["reopened"]["id"],
                "to_status_id": by_slug["active"]["id"],
                "requires_reason": True,
            }
        ],
    )
    assert put_rules.status_code == 200

    # Blocked jump to Draft
    blocked = await api_client.post(
        f"/api/v1/contracts/{contract_id}/transition",
        headers=headers_a,
        json={"target_status_id": by_slug["draft"]["id"], "reason": "Try bypass"},
    )
    assert blocked.status_code == 400
    assert blocked.json()["error"]["code"] == "CONTRACT_TRANSITION_BLOCKED"

    # Missing reason on strict rule -> 422
    no_reason = await api_client.post(
        f"/api/v1/contracts/{contract_id}/transition",
        headers=headers_a,
        json={"target_status_id": by_slug["active"]["id"]},
    )
    assert no_reason.status_code == 422

    # Allowed transition with reason -> 200
    allowed = await api_client.post(
        f"/api/v1/contracts/{contract_id}/transition",
        headers=headers_a,
        json={"target_status_id": by_slug["active"]["id"], "reason": "Addendum finalized"},
    )
    assert allowed.status_code == 200

    # Amendment & Renewal create linked contracts
    amend = await api_client.post(
        f"/api/v1/contracts/{contract_id}/amend",
        headers=headers_a,
        json={"reason": "Add seat count"},
    )
    assert amend.status_code == 201
    assert amend.json()["id"] != contract_id

    # Cross-tenant contract read -> 404
    cross = await api_client.get(f"/api/v1/contracts/{contract_id}", headers=headers_b)
    assert cross.status_code == 404

    # RLS verification under clm_app_user on contracts table
    app_engine = create_async_engine(
        "postgresql+psycopg://clm_app_user:clm_app_dev_password@postgres:5432/clm_db"
    )
    try:
        async with app_engine.begin() as conn:
            await conn.execute(
                text("SELECT set_config('app.current_organization_id', :org_id, true)"),
                {"org_id": org_b_id},
            )
            org_b_contracts = (
                (
                    await conn.execute(
                        text("SELECT id FROM contracts WHERE id = :cid"),
                        {"cid": contract_id},
                    )
                )
                .scalars()
                .all()
            )
            assert org_b_contracts == []
    finally:
        await app_engine.dispose()
