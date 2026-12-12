import secrets

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.exc import ProgrammingError
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.security import uuid7
from tests.isolation.test_rbac_and_rls import _register_and_login


async def test_audit_log_immutability_under_app_role_and_quota_rate_limits(
    api_client: httpx.AsyncClient,
):
    token, org_id, email = await _register_and_login(
        api_client, prefix="sec", org_name=f"Security Org {secrets.token_hex(3)}"
    )
    headers = {"Authorization": f"Bearer {token}", "X-Organization-Id": org_id}

    # 1. Verify PostgreSQL clm_app_user cannot UPDATE or DELETE immutable audit_logs
    app_engine = create_async_engine(
        "postgresql+psycopg://clm_app_user:clm_app_dev_password@postgres:5432/clm_db"
    )
    try:
        async with app_engine.begin() as conn:
            await conn.execute(
                text("SELECT set_config('app.current_organization_id', :org_id, true)"),
                {"org_id": org_id},
            )
            with pytest.raises(ProgrammingError):
                await conn.execute(
                    text("DELETE FROM audit_logs WHERE organization_id = :org_id"),
                    {"org_id": org_id},
                )
        async with app_engine.begin() as conn:
            await conn.execute(
                text("SELECT set_config('app.current_organization_id', :org_id, true)"),
                {"org_id": org_id},
            )
            with pytest.raises(ProgrammingError):
                await conn.execute(
                    text(
                        "UPDATE audit_logs SET action = 'tampered' WHERE organization_id = :org_id"
                    ),
                    {"org_id": org_id},
                )
    finally:
        await app_engine.dispose()

    # 2. Verify unsupported MIME type blocked on upload intent (422)
    bad_upload = await api_client.post(
        "/api/v1/documents/upload-intent",
        headers=headers,
        json={
            "title": "Malicious Executable",
            "filename": "payload.exe",
            "mime_type": "application/x-msdownload",
            "file_size_bytes": 1024,
            "sha256_checksum": "0" * 64,
        },
    )
    assert bad_upload.status_code == 422

    # 3. Verify AI monthly token budget enforcement returns 429
    upd_cfg = await api_client.put(
        "/api/v1/ai/config",
        headers=headers,
        json={"monthly_token_budget": 10},
    )
    assert upd_cfg.status_code == 200

    await api_client.post("/api/v1/ai/draft", headers=headers, json={"prompt": "Short NDA clause"})
    over_budget = await api_client.post(
        "/api/v1/ai/draft", headers=headers, json={"prompt": "Second request over budget"}
    )
    assert over_budget.status_code == 429

    # 4. Verify login rate limiter blocks brute force with 429
    brute_email = f"brute_{uuid7().hex[:8]}@example.com"
    statuses = []
    for _ in range(12):
        resp = await api_client.post(
            "/api/v1/auth/login",
            json={"email": brute_email, "password": "WrongPassword123!"},
        )
        statuses.append(resp.status_code)
    assert 429 in statuses
