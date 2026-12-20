import io
import uuid

import pytest
from docx import Document as DocxDocument
from httpx import AsyncClient

from app.core.config import settings
from app.core.database import async_session_factory
from app.modules.outbox.jobs import claim_due_jobs, enqueue_job, mark_job_failed, mark_job_succeeded
from tests.isolation.test_rbac_and_rls import _register_and_login


def _make_docx_bytes(text: str) -> bytes:
    doc = DocxDocument()
    doc.add_paragraph(text)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _extract_docx_text(data: bytes) -> str:
    doc = DocxDocument(io.BytesIO(data))
    return "\n".join(p.text for p in doc.paragraphs)


async def test_health_ready_with_deferred_redis(api_client: AsyncClient, monkeypatch) -> None:
    monkeypatch.setattr(settings, "redis_enabled", False)
    res = await api_client.get("/api/v1/health/ready")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ready"
    assert body["checks"]["database"]["ok"] is True
    assert body["checks"]["storage"]["ok"] is True
    assert body["checks"]["redis"]["status"] == "deferred"
    assert body["checks"]["redis"]["skipped"] is True


async def test_postgres_background_job_idempotency_and_retries() -> None:
    idem_key = f"test-job-{uuid.uuid4()}"
    async with async_session_factory() as db_session:
        j1 = await enqueue_job(
            db_session,
            job_type="email.send",
            payload={"recipient_email": "a@example.com"},
            idempotency_key=idem_key,
            max_attempts=2,
        )
        j2 = await enqueue_job(
            db_session,
            job_type="email.send",
            payload={"recipient_email": "a@example.com"},
            idempotency_key=idem_key,
            max_attempts=2,
        )
        assert j1 is not None and j2 is not None
        assert j1.id == j2.id

        claimed = await claim_due_jobs(db_session, limit=25)
        target = next(j for j in claimed if j.id == j1.id)
        assert target.status == "running"
        assert target.attempts == 1

        mark_job_failed(target, "transient failure")
        assert target.status == "retry"
        assert target.error_message == "transient failure"

        mark_job_succeeded(target)
        assert target.status == "completed"
        assert target.completed_at is not None
        await db_session.rollback()


@pytest.mark.asyncio
async def test_template_upload_contract_wizard_webdav_and_versioning(
    api_client: AsyncClient,
) -> None:
    token_a, org_a_id, _ = await _register_and_login(
        api_client, prefix="tpl_a", org_name=f"Clausen Test A {uuid.uuid4().hex[:6]}"
    )
    token_b, org_b_id, _ = await _register_and_login(
        api_client, prefix="tpl_b", org_name=f"Clausen Test B {uuid.uuid4().hex[:6]}"
    )

    headers_a = {"Authorization": f"Bearer {token_a}", "X-Organization-Id": org_a_id}
    headers_b = {"Authorization": f"Bearer {token_b}", "X-Organization-Id": org_b_id}

    # 1. Upload DOCX template with dynamic placeholders
    tpl_bytes = _make_docx_bytes(
        "Agreement {{contract_title}} between {{party_name}} and {{counterparty_name}} "
        "effective {{effective_date}} governed by {{governing_law}}."
    )
    docx_mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    up_res = await api_client.post(
        "/api/v1/templates/upload",
        headers=headers_a,
        data={"name": "Standard Services Agreement", "description": "Reusable vendor MSA"},
        files={"file": ("msa_template.docx", tpl_bytes, docx_mime)},
    )
    assert up_res.status_code == 201, up_res.text
    tmpl = up_res.json()
    keys = {f["key"] for f in tmpl["current_version"]["variables_schema"]}
    expected = {
        "contract_title",
        "party_name",
        "counterparty_name",
        "effective_date",
        "governing_law",
    }
    assert expected <= keys

    # Tenant B cannot access Org A's template
    get_b = await api_client.get(f"/api/v1/templates/{tmpl['id']}", headers=headers_b)
    assert get_b.status_code == 404

    # 2. Missing required template fields blocked before generating draft
    bad_contract = await api_client.post(
        "/api/v1/contracts",
        headers=headers_a,
        json={
            "title": "Incomplete Contract",
            "template_id": tmpl["id"],
            "template_variables": {},
        },
    )
    assert bad_contract.status_code == 422

    # 3. Create contract from template -> generates independent v1 DOCX
    create_res = await api_client.post(
        "/api/v1/contracts",
        headers=headers_a,
        json={
            "title": "Northstar MSA 2026",
            "effective_date": "2026-01-15",
            "governing_law": "Delaware",
            "template_id": tmpl["id"],
            "template_variables": {
                "contract_title": "Northstar MSA 2026",
                "counterparty_name": "Northstar Cloud Ltd",
                "effective_date": "2026-01-15",
                "governing_law": "Delaware",
            },
            "generate_draft_format": "docx",
        },
    )
    assert create_res.status_code == 201, create_res.text
    contract = create_res.json()
    assert contract["template_id"] == tmpl["id"]
    assert contract["source_template_name"] == "Standard Services Agreement"
    assert contract["source_template_version_number"] == 1
    doc_id = contract["primary_document_id"]
    assert doc_id is not None

    # 4. Open WebDAV session
    wd_sess = await api_client.post(
        f"/api/v1/documents/{doc_id}/webdav-session", headers=headers_a
    )
    assert wd_sess.status_code == 200, wd_sess.text
    sess = wd_sess.json()
    assert sess["office_uri"].startswith("ms-word:ofe|u|")
    dav_path = "/api/v1/webdav/" + sess["webdav_url"].split("/api/v1/webdav/")[1]

    # OPTIONS / PROPFIND / GET / HEAD
    opt = await api_client.request("OPTIONS", dav_path)
    assert opt.status_code == 200
    assert "1, 2" in opt.headers.get("DAV", "")
    assert opt.headers.get("MS-Author-Via") == "DAV"

    pf = await api_client.request("PROPFIND", dav_path)
    assert pf.status_code == 207
    assert "multistatus" in pf.text

    get_v1 = await api_client.get(dav_path)
    assert get_v1.status_code == 200
    v1_text = _extract_docx_text(get_v1.content)
    assert "Northstar MSA 2026" in v1_text
    assert "Northstar Cloud Ltd" in v1_text
    assert "Delaware" in v1_text

    head_v1 = await api_client.head(dav_path)
    assert head_v1.status_code == 200
    assert head_v1.headers.get("ETag")

    # 5. LOCK -> corrupt PUT rejected (422) -> valid PUT creates v2 -> duplicate PUT is 204
    lock_res = await api_client.request("LOCK", dav_path, content=b"<owner>Owner A</owner>")
    assert lock_res.status_code == 200
    lock_token = lock_res.headers.get("Lock-Token")
    assert lock_token

    bad_put = await api_client.put(dav_path, content=b"not-a-valid-docx-payload")
    assert bad_put.status_code == 422

    edited_bytes = _make_docx_bytes("Northstar MSA 2026 — Negotiated Clause Update v2")
    put_v2 = await api_client.put(
        dav_path,
        content=edited_bytes,
        headers={"If": f"({lock_token})", "Content-Type": docx_mime},
    )
    assert put_v2.status_code == 201

    dup_put = await api_client.put(
        dav_path,
        content=edited_bytes,
        headers={"If": f"({lock_token})"},
    )
    assert dup_put.status_code == 204

    unlock_res = await api_client.request("UNLOCK", dav_path, headers={"Lock-Token": lock_token})
    assert unlock_res.status_code == 204

    # 6. Verify version history (v1 template draft + v2 desktop edit), restore v1 -> v3
    vers_res = await api_client.get(f"/api/v1/documents/{doc_id}/versions", headers=headers_a)
    assert vers_res.status_code == 200
    vers = vers_res.json()
    assert [v["version_number"] for v in vers] == [2, 1]
    assert vers[0]["source_type"] == "webdav"
    assert vers[1]["source_type"] == "template_gen"

    v1_id = vers[1]["id"]
    restore_res = await api_client.post(
        f"/api/v1/documents/{doc_id}/versions/{v1_id}/restore", headers=headers_a
    )
    assert restore_res.status_code == 201
    assert restore_res.json()["version_number"] == 3
    assert restore_res.json()["source_type"] == "restore"

    # Original template remains unchanged at v1
    tpl_after = (await api_client.get(f"/api/v1/templates/{tmpl['id']}", headers=headers_a)).json()
    assert tpl_after["current_version"]["version_number"] == 1


@pytest.mark.asyncio
async def test_seed_sample_templates_isolation_and_contract_generation(
    api_client: AsyncClient,
) -> None:
    token_a, org_a_id, _ = await _register_and_login(
        api_client, prefix="smp_a", org_name=f"Sample Org A {uuid.uuid4().hex[:6]}"
    )
    token_b, org_b_id, _ = await _register_and_login(
        api_client, prefix="smp_b", org_name=f"Sample Org B {uuid.uuid4().hex[:6]}"
    )
    headers_a = {"Authorization": f"Bearer {token_a}", "X-Organization-Id": org_a_id}
    headers_b = {"Authorization": f"Bearer {token_b}", "X-Organization-Id": org_b_id}

    # Seed 5 sample templates into Org A
    seed_res = await api_client.post("/api/v1/templates/seed-samples", headers=headers_a)
    assert seed_res.status_code == 201, seed_res.text
    seeded = seed_res.json()
    assert len(seeded) == 5

    # Idempotent re-seed creates 0 duplicates
    seed_again = await api_client.post("/api/v1/templates/seed-samples", headers=headers_a)
    assert seed_again.status_code == 201
    assert seed_again.json() == []

    # Org B does NOT see any of Org A's seeded templates
    list_b = await api_client.get("/api/v1/templates", headers=headers_b)
    assert list_b.status_code == 200
    assert list_b.json() == []

    # Create a contract from the Mutual NDA sample template with realistic values
    nda = next(t for t in seeded if "Mutual Non Disclosure Agreement" in t["name"])
    create_res = await api_client.post(
        "/api/v1/contracts",
        headers=headers_a,
        json={
            "title": "Acme Evaluation NDA",
            "effective_date": "2026-02-01",
            "expiry_date": "2027-02-01",
            "governing_law": "State of Delaware",
            "template_id": nda["id"],
            "template_variables": {
                "contract_title": "Acme Evaluation NDA",
                "provider_legal_name": "Sample Org A Inc.",
                "client_legal_name": "Acme Robotics Ltd.",
                "effective_date": "2026-02-01",
                "expiry_date": "2027-02-01",
                "permitted_purpose": "Joint product integration evaluation",
                "confidentiality_term": "3 years",
                "governing_law": "State of Delaware",
                "party_signatory_name": "Jordan Lee",
                "party_signatory_title": "VP Legal",
                "signatory_name": "Maya Patel",
                "counterparty_signatory_title": "General Counsel",
            },
            "generate_draft_format": "docx",
        },
    )
    assert create_res.status_code == 201, create_res.text
    contract = create_res.json()
    doc_id = contract["primary_document_id"]
    assert doc_id is not None

    # Fetch generated v1 DOCX via WebDAV GET and verify zero raw placeholders remain
    wd_sess = await api_client.post(
        f"/api/v1/documents/{doc_id}/webdav-session", headers=headers_a
    )
    assert wd_sess.status_code == 200
    dav_path = "/api/v1/webdav/" + wd_sess.json()["webdav_url"].split("/api/v1/webdav/")[1]
    raw = await api_client.get(dav_path)
    assert raw.status_code == 200

    doc = DocxDocument(io.BytesIO(raw.content))
    full_text = "\n".join(
        [p.text for p in doc.paragraphs]
        + [c.text for tbl in doc.tables for row in tbl.rows for c in row.cells]
    )
    assert "Acme Robotics Ltd." in full_text
    assert "Joint product integration evaluation" in full_text
    assert "{{" not in full_text and "}}" not in full_text

    # Original template stays at version 1 and is untouched
    nda_after = (await api_client.get(f"/api/v1/templates/{nda['id']}", headers=headers_a)).json()
    assert nda_after["current_version"]["version_number"] == 1
