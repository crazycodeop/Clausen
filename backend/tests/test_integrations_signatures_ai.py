import hashlib
import secrets

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.core.exceptions import AuthenticationError
from app.core.security import decrypt_aes_gcm, encrypt_aes_gcm, uuid7
from app.modules.templates.renderer import render_pdf_bytes
from tests.isolation.test_rbac_and_rls import _register_and_login


async def test_integrations_signatures_and_ai_rag_end_to_end(
    api_client: httpx.AsyncClient, monkeypatch
):
    monkeypatch.setattr(settings, "s3_public_endpoint_url", "http://minio:9000")

    token_a, org_a_id, _ = await _register_and_login(
        api_client, prefix="phase10a", org_name=f"IntAI Org A {secrets.token_hex(3)}"
    )
    token_b, org_b_id, _ = await _register_and_login(
        api_client, prefix="phase10b", org_name=f"IntAI Org B {secrets.token_hex(3)}"
    )
    headers_a = {"Authorization": f"Bearer {token_a}", "X-Organization-Id": org_a_id}
    headers_b = {"Authorization": f"Bearer {token_b}", "X-Organization-Id": org_b_id}

    # 1. AES-256-GCM AAD Binding Check + Credential Vault
    fake_id = uuid7()
    cipher = encrypt_aes_gcm('{"api_key":"sk_test_123456"}', aad=f"{org_a_id}:{fake_id}")
    with pytest.raises(AuthenticationError):
        decrypt_aes_gcm(cipher, aad=f"{org_b_id}:{fake_id}")

    cred_resp = await api_client.post(
        "/api/v1/integrations",
        headers=headers_a,
        json={
            "category": "ai",
            "provider_code": "groq",
            "label": "Test Groq Credential",
            "secret_payload": {"api_key": "gsk_test_secret_abcdef"},
        },
    )
    assert cred_resp.status_code == 201, cred_resp.text
    cred_id = cred_resp.json()["id"]
    assert cred_resp.json()["secret_hint"] == "gsk_...cdef"
    assert "gsk_test_secret_abcdef" not in cred_resp.text

    rot_resp = await api_client.post(
        f"/api/v1/integrations/{cred_id}/rotate",
        headers=headers_a,
        json={"secret_payload": {"api_key": "gsk_rotated_9999"}},
    )
    assert rot_resp.status_code == 200
    assert "9999" in rot_resp.json()["secret_hint"]

    wh_resp = await api_client.post(
        "/api/v1/webhooks",
        headers=headers_a,
        json={
            "url": "https://hooks.example.com/clm-events",
            "subscribed_events": ["contract.created", "signature.completed"],
        },
    )
    assert wh_resp.status_code == 201, wh_resp.text
    assert wh_resp.json()["signing_secret"]

    # 2. Contract + PDF Upload for Signature & RAG
    contract_resp = await api_client.post(
        "/api/v1/contracts",
        headers=headers_a,
        json={
            "title": "Enterprise Cloud MSA",
            "description": "Liability capped at 12 months fees with 30 days termination notice.",
            "contract_value": 50000,
        },
    )
    assert contract_resp.status_code == 201
    contract_id = contract_resp.json()["id"]

    pdf_bytes = render_pdf_bytes(
        "Enterprise Cloud MSA",
        "Section 1. Confidentiality lasts five years.\n"
        "Section 2. Limitation of Liability is capped at twelve months of subscription fees.\n"
        "Section 3. Either party may terminate with 30 days prior written notice.",
    )
    intent = (
        await api_client.post(
            "/api/v1/documents/upload-intent",
            headers=headers_a,
            json={
                "title": "Enterprise Cloud MSA Draft",
                "contract_id": contract_id,
                "filename": "enterprise_msa.pdf",
                "mime_type": "application/pdf",
                "file_size_bytes": len(pdf_bytes),
                "sha256_checksum": hashlib.sha256(pdf_bytes).hexdigest(),
            },
        )
    ).json()

    async with httpx.AsyncClient(timeout=10.0) as s3_http:
        put_r = await s3_http.put(
            intent["upload_url"], content=pdf_bytes, headers=intent["headers"]
        )
        assert put_r.status_code in (200, 204), put_r.text

    fin = await api_client.post(
        f"/api/v1/documents/{intent['document_id']}/versions/{intent['version_id']}/finalize",
        headers=headers_a,
    )
    assert fin.status_code == 200
    version_id = fin.json()["id"]

    # 3. Sandbox Signature Flow + Mandatory Compliance Disclaimer + Webhook Idempotency
    prov_resp = await api_client.post(
        "/api/v1/signatures/providers",
        headers=headers_a,
        json={
            "provider_code": "sandbox",
            "display_name": "Sandbox Test Signer",
            "environment": "sandbox",
            "is_default": True,
        },
    )
    assert prov_resp.status_code == 201

    sig_resp = await api_client.post(
        "/api/v1/signatures/requests",
        headers=headers_a,
        json={
            "contract_id": contract_id,
            "document_version_id": version_id,
            "title": "MSA Execution Envelope",
            "signing_order": "sequential",
            "participants": [
                {"name": "Legal Counsel", "email": "legal@example.com", "role": "signer"}
            ],
        },
    )
    assert sig_resp.status_code == 201, sig_resp.text
    sig_data = sig_resp.json()
    assert sig_data["is_sandbox"] is True
    assert sig_data["sandbox_disclaimer"] == "SANDBOX / NON-BINDING TEST SIGNATURE"
    sig_id = sig_data["id"]

    evt_id = f"evt_{secrets.token_hex(6)}"
    wh_sig = await api_client.post(
        "/api/v1/webhooks/signatures/sandbox",
        headers={"X-Webhook-Event-Id": evt_id},
        json={
            "provider_envelope_id": sig_data["provider_envelope_id"],
            "event_type": "completed",
            "participant_email": "legal@example.com",
        },
    )
    assert wh_sig.status_code == 200, wh_sig.text
    assert wh_sig.json()["status"] == "completed"
    sig_detail = (
        await api_client.get(f"/api/v1/signatures/requests/{sig_id}", headers=headers_a)
    ).json()
    assert sig_detail["signed_document_version_id"] is not None
    assert sig_detail["certificate_document_version_id"] is not None

    # Replay same webhook event id -> blocked with 409 Conflict
    wh_dup = await api_client.post(
        "/api/v1/webhooks/signatures/sandbox",
        headers={"X-Webhook-Event-Id": evt_id},
        json={
            "provider_envelope_id": sig_data["provider_envelope_id"],
            "event_type": "completed",
        },
    )
    assert wh_dup.status_code == 409

    # 4. AI Extraction (must stay unreviewed & NOT mutate contract until human verify!)
    ext_resp = await api_client.post(
        f"/api/v1/ai/contracts/{contract_id}/extract",
        headers=headers_a,
    )
    assert ext_resp.status_code == 200, ext_resp.text
    task_data = ext_resp.json()
    assert task_data["verification_status"] == "unreviewed"

    c_before = (await api_client.get(f"/api/v1/contracts/{contract_id}", headers=headers_a)).json()
    assert float(c_before["contract_value"]) == 50000.0

    ver_resp = await api_client.post(
        f"/api/v1/ai/tasks/{task_data['id']}/verify",
        headers=headers_a,
        json={"verification_status": "verified", "apply_fields": {"contract_value": 125000}},
    )
    assert ver_resp.status_code == 200
    assert ver_resp.json()["verification_status"] == "verified"

    c_after = (await api_client.get(f"/api/v1/contracts/{contract_id}", headers=headers_a)).json()
    assert float(c_after["contract_value"]) == 125000.0

    # 5. Hybrid RAG Conversation with Page Citations + AI Playbook Run
    conv = (
        await api_client.post(
            "/api/v1/ai/conversations",
            headers=headers_a,
            json={"scope_type": "contract", "contract_id": contract_id, "title": "Liability Check"},
        )
    ).json()
    msg_resp = await api_client.post(
        f"/api/v1/ai/conversations/{conv['id']}/messages",
        headers=headers_a,
        json={"content": "What is the limitation of liability cap and notice period?"},
    )
    assert msg_resp.status_code == 201, msg_resp.text
    msg_data = msg_resp.json()
    assert len(msg_data["citations"]) >= 1
    assert msg_data["citations"][0]["page_number"] >= 1
    assert msg_data["citations"][0]["document_id"] == intent["document_id"]

    pb = (
        await api_client.post(
            "/api/v1/ai/playbooks",
            headers=headers_a,
            json={
                "name": "Buyer Liability Standard",
                "rules": [
                    {
                        "rule_title": "Liability Cap",
                        "preferred_position": "12 months fees",
                        "severity": "high",
                    }
                ],
            },
        )
    ).json()
    pb_run = await api_client.post(
        f"/api/v1/ai/contracts/{contract_id}/run-playbook",
        headers=headers_a,
        json={"playbook_id": pb["id"]},
    )
    assert pb_run.status_code == 200, pb_run.text
    assert pb_run.json()["overall_score"] == 100.0
    assert pb_run.json()["findings"][0]["status"] == "pass"

    # 6. Cross-tenant HTTP & DB RLS Isolation Checks
    assert (
        await api_client.get(f"/api/v1/signatures/requests/{sig_id}", headers=headers_b)
    ).status_code == 404
    assert (
        await api_client.get(f"/api/v1/ai/conversations/{conv['id']}/messages", headers=headers_b)
    ).status_code == 404
    assert (
        await api_client.post(f"/api/v1/integrations/{cred_id}/test", headers=headers_b)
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
                    text("SELECT id FROM integration_credentials WHERE id = :cid"),
                    {"cid": cred_id},
                )
            ).scalars().all() == []
            assert (
                await conn.execute(
                    text("SELECT id FROM signature_requests WHERE id = :sid"),
                    {"sid": sig_id},
                )
            ).scalars().all() == []
            assert (
                await conn.execute(
                    text("SELECT id FROM document_chunks WHERE contract_id = :cid"),
                    {"cid": contract_id},
                )
            ).scalars().all() == []
    finally:
        await app_engine.dispose()
