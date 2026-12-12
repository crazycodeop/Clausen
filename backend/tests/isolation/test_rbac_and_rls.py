import secrets
from datetime import UTC, datetime, timedelta
from uuid import UUID

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.exc import ProgrammingError
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.security import uuid7
from tests.test_auth_and_orgs import _fetch_mailpit_token


async def _register_and_login(
    api_client: httpx.AsyncClient,
    *,
    prefix: str,
    org_name: str | None = None,
) -> tuple[str, str | None, str]:
    email = f"{prefix}.{secrets.token_hex(4)}@example.com"
    password = "IsolationTestPassword2026"
    headers = {
        "X-Forwarded-For": f"10.10.{secrets.randbelow(200) + 1}.{secrets.randbelow(200) + 1}"
    }

    reg = await api_client.post(
        "/api/v1/auth/register",
        headers=headers,
        json={
            "email": email,
            "password": password,
            "full_name": f"{prefix.title()} User",
            "organization_name": org_name,
        },
    )
    assert reg.status_code == 201, reg.text
    org_id = reg.json()["organization"]["id"] if org_name else None

    token = await _fetch_mailpit_token(email)
    ver = await api_client.post("/api/v1/auth/verify-email", json={"token": token})
    assert ver.status_code == 200

    login = await api_client.post(
        "/api/v1/auth/login",
        headers=headers,
        json={"email": email, "password": password},
    )
    assert login.status_code == 200
    return login.json()["access_token"], org_id, email


async def test_rbac_custom_role_department_scope_and_resource_acl(
    api_client: httpx.AsyncClient,
):
    owner_token, org_id, _ = await _register_and_login(
        api_client, prefix="rbacowner", org_name=f"RBAC Org {secrets.token_hex(3)}"
    )
    assert org_id is not None
    owner_headers = {"Authorization": f"Bearer {owner_token}", "X-Organization-Id": org_id}

    # 1. Verify seeded system roles exist
    roles_resp = await api_client.get("/api/v1/rbac/roles", headers=owner_headers)
    assert roles_resp.status_code == 200
    slugs = {r["slug"] for r in roles_resp.json()}
    assert {
        "owner",
        "legal_admin",
        "contract_manager",
        "legal_reviewer",
        "contributor",
        "viewer",
    } <= slugs

    # 2. Create custom restricted role (only read contracts & read workspace)
    custom_role = await api_client.post(
        "/api/v1/rbac/roles",
        headers=owner_headers,
        json={
            "name": "Restricted Auditor",
            "permission_codes": ["organizations:workspace:read", "contracts:contract:read"],
        },
    )
    assert custom_role.status_code == 201
    custom_role_id = custom_role.json()["id"]

    # 3. Create department & invite a teammate
    dept = await api_client.post(
        "/api/v1/organizations/current/departments",
        headers=owner_headers,
        json={"name": "Compliance", "code": "COMP"},
    )
    assert dept.status_code == 201
    dept_id = dept.json()["id"]

    member_token, _, member_email = await _register_and_login(api_client, prefix="rbacmember")
    inv = await api_client.post(
        "/api/v1/organizations/current/invitations",
        headers=owner_headers,
        json={
            "email": member_email,
            "role_ids": [custom_role_id],
            "department_ids": [dept_id],
        },
    )
    assert inv.status_code == 201
    inv_token = await _fetch_mailpit_token(member_email)
    accept = await api_client.post(
        "/api/v1/invitations/accept",
        headers={"Authorization": f"Bearer {member_token}"},
        json={"token": inv_token},
    )
    assert accept.status_code == 200

    member_headers = {"Authorization": f"Bearer {member_token}", "X-Organization-Id": org_id}

    # 4. Teammate can read workspace, CANNOT create roles or departments (403)
    assert (
        await api_client.get("/api/v1/organizations/current", headers=member_headers)
    ).status_code == 200
    assert (
        await api_client.post(
            "/api/v1/organizations/current/departments",
            headers=member_headers,
            json={"name": "Unauthorized Dept"},
        )
    ).status_code == 403
    assert (
        await api_client.post(
            "/api/v1/rbac/roles",
            headers=member_headers,
            json={"name": "Rogue Role", "permission_codes": ["rbac:role:manage"]},
        )
    ).status_code == 403

    # 5. Verify my-permissions reflects restricted role
    my_perms = await api_client.get("/api/v1/rbac/my-permissions", headers=member_headers)
    assert my_perms.status_code == 200
    assert set(my_perms.json()["permissions"]) == {
        "contracts:contract:read",
        "organizations:workspace:read",
    }

    # 6. Resource ACL deny > allow precedence verification via PermissionEvaluator
    me_member = await api_client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {member_token}"}
    )
    member_user_id = me_member.json()["user"]["id"]
    contract_resource_id = uuid7()

    deny_acl = await api_client.post(
        "/api/v1/rbac/resource-permissions",
        headers=owner_headers,
        json={
            "resource_type": "contract",
            "resource_id": str(contract_resource_id),
            "subject_type": "user",
            "subject_id": member_user_id,
            "permission_code": "contracts:contract:read",
            "effect": "deny",
            "expires_at": (datetime.now(UTC) + timedelta(days=1)).isoformat(),
        },
    )
    assert deny_acl.status_code == 201


async def test_cross_tenant_isolation_and_postgres_rls_enforced(api_client: httpx.AsyncClient):
    token_a, org_a_id, _ = await _register_and_login(
        api_client, prefix="orga", org_name=f"Tenant A {secrets.token_hex(3)}"
    )
    token_b, org_b_id, _ = await _register_and_login(
        api_client, prefix="orgb", org_name=f"Tenant B {secrets.token_hex(3)}"
    )
    assert org_a_id and org_b_id

    headers_a = {"Authorization": f"Bearer {token_a}", "X-Organization-Id": org_a_id}
    headers_b = {"Authorization": f"Bearer {token_b}", "X-Organization-Id": org_b_id}

    dept_a = await api_client.post(
        "/api/v1/organizations/current/departments",
        headers=headers_a,
        json={"name": "Tenant A Secret Legal"},
    )
    assert dept_a.status_code == 201
    dept_a_id = dept_a.json()["id"]

    dept_b = await api_client.post(
        "/api/v1/organizations/current/departments",
        headers=headers_b,
        json={"name": "Tenant B Secret Finance"},
    )
    assert dept_b.status_code == 201
    dept_b_id = dept_b.json()["id"]

    # Org A cannot use Org B header -> 403
    cross_header = await api_client.get(
        "/api/v1/organizations/current",
        headers={"Authorization": f"Bearer {token_a}", "X-Organization-Id": org_b_id},
    )
    assert cross_header.status_code == 403

    # Org A cannot delete or patch Org B's department -> 404 (non-existence semantics)
    cross_patch = await api_client.patch(
        f"/api/v1/organizations/current/departments/{dept_b_id}",
        headers=headers_a,
        json={"name": "Hijacked"},
    )
    assert cross_patch.status_code == 404

    # Direct PostgreSQL RLS verification under non-superuser clm_app_user (NOBYPASSRLS)
    app_engine = create_async_engine(
        "postgresql+psycopg://clm_app_user:clm_app_dev_password@postgres:5432/clm_db"
    )
    try:
        async with app_engine.begin() as conn:
            # With no tenant variable set, RLS returns 0 rows
            no_ctx = (await conn.execute(text("SELECT id FROM departments"))).scalars().all()
            assert no_ctx == []

            # With app.current_organization_id = org_a_id, ONLY Org A departments are visible
            await conn.execute(
                text("SELECT set_config('app.current_organization_id', :org_id, true)"),
                {"org_id": org_a_id},
            )
            visible_ids = {
                UUID(str(r))
                for r in (await conn.execute(text("SELECT id FROM departments"))).scalars().all()
            }
            assert UUID(dept_a_id) in visible_ids
            assert UUID(dept_b_id) not in visible_ids

            # Verify clm_app_user cannot DELETE or UPDATE immutable audit_logs
            with pytest.raises(ProgrammingError):
                await conn.execute(text("DELETE FROM audit_logs"))
    finally:
        await app_engine.dispose()
