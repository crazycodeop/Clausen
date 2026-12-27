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
    wd_sess = await api_client.post(f"/api/v1/documents/{doc_id}/webdav-session", headers=headers_a)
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
    wd_sess = await api_client.post(f"/api/v1/documents/{doc_id}/webdav-session", headers=headers_a)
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


def test_tiptap_rich_json_renders_tables_page_breaks_images_to_docx_and_pdf() -> None:
    import base64

    from app.modules.templates.renderer import (
        render_tiptap_docx_bytes,
        render_tiptap_pdf_bytes,
        tiptap_json_to_html,
        tiptap_json_to_text,
    )

    # 1x1 transparent PNG
    tiny_png = base64.b64encode(
        base64.b64decode(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk"
            "+A8AAQUBAScY42YAAAAASUVORK5CYII="
        )
    ).decode()
    rich_doc = {
        "type": "doc",
        "content": [
            {
                "type": "heading",
                "attrs": {"level": 1, "textAlign": "center"},
                "content": [{"type": "text", "text": "Agreement for {{counterparty_name}}"}],
            },
            {
                "type": "paragraph",
                "content": [
                    {"type": "text", "text": "Bold", "marks": [{"type": "bold"}]},
                    {"type": "text", "text": " and "},
                    {"type": "text", "text": "Underlined", "marks": [{"type": "underline"}]},
                ],
            },
            {
                "type": "table",
                "content": [
                    {
                        "type": "tableRow",
                        "content": [
                            {
                                "type": "tableHeader",
                                "content": [
                                    {
                                        "type": "paragraph",
                                        "content": [{"type": "text", "text": "Term"}],
                                    }
                                ],
                            },
                            {
                                "type": "tableHeader",
                                "content": [
                                    {
                                        "type": "paragraph",
                                        "content": [{"type": "text", "text": "Value"}],
                                    }
                                ],
                            },
                        ],
                    },
                    {
                        "type": "tableRow",
                        "content": [
                            {
                                "type": "tableCell",
                                "content": [
                                    {
                                        "type": "paragraph",
                                        "content": [{"type": "text", "text": "Fee"}],
                                    }
                                ],
                            },
                            {
                                "type": "tableCell",
                                "content": [
                                    {
                                        "type": "paragraph",
                                        "content": [{"type": "text", "text": "{{contract_value}}"}],
                                    }
                                ],
                            },
                        ],
                    },
                ],
            },
            {"type": "pageBreak"},
            {
                "type": "image",
                "attrs": {"src": f"data:image/png;base64,{tiny_png}", "width": "50%"},
            },
            {
                "type": "paragraph",
                "content": [{"type": "text", "text": "Page two content."}],
            },
        ],
    }
    vars_map = {"counterparty_name": "Acme Corp", "contract_value": "$50,000"}

    # HTML & text conversion
    html_out = tiptap_json_to_html(rich_doc)
    assert "<table>" in html_out
    assert "tiptap-page-break" in html_out
    assert "data:image/png;base64," in html_out
    txt_out = tiptap_json_to_text(rich_doc)
    assert "--- PAGE BREAK ---" in txt_out
    assert "{{contract_value}}" in txt_out

    # DOCX export verifies tables, page break XML, embedded media, and placeholder substitution
    docx_bytes = render_tiptap_docx_bytes("Rich Contract", rich_doc, vars_map)
    parsed = DocxDocument(io.BytesIO(docx_bytes))
    all_text = "\n".join(
        [p.text for p in parsed.paragraphs]
        + [c.text for t in parsed.tables for r in t.rows for c in r.cells]
    )
    assert "Acme Corp" in all_text
    assert "$50,000" in all_text
    assert "Page two content." in all_text
    assert len(parsed.tables) == 1
    assert len(parsed.inline_shapes) == 1
    assert any('w:type="page"' in p._p.xml for p in parsed.paragraphs)

    # PDF export succeeds cleanly with multi-page break + table + image
    pdf_bytes = render_tiptap_pdf_bytes("Rich Contract", rich_doc, vars_map)
    assert pdf_bytes.startswith(b"%PDF-")
    assert len(pdf_bytes) > 1000


@pytest.mark.asyncio
async def test_template_download_and_preview_file_endpoints(api_client: AsyncClient) -> None:
    token_a, org_a_id, _ = await _register_and_login(
        api_client, prefix="dl_a", org_name=f"Download Org A {uuid.uuid4().hex[:6]}"
    )
    token_b, org_b_id, _ = await _register_and_login(
        api_client, prefix="dl_b", org_name=f"Download Org B {uuid.uuid4().hex[:6]}"
    )
    headers_a = {"Authorization": f"Bearer {token_a}", "X-Organization-Id": org_a_id}
    headers_b = {"Authorization": f"Bearer {token_b}", "X-Organization-Id": org_b_id}

    seeded = (await api_client.post("/api/v1/templates/seed-samples", headers=headers_a)).json()
    nda = next(t for t in seeded if "Mutual Non Disclosure Agreement" in t["name"])

    # 1. Download original DOCX template
    dl = await api_client.get(f"/api/v1/templates/{nda['id']}/download", headers=headers_a)
    assert dl.status_code == 200
    assert "attachment" in dl.headers.get("content-disposition", "")
    assert dl.content.startswith(b"PK\x03\x04")

    # Tenant B cannot download Org A's template
    dl_b = await api_client.get(f"/api/v1/templates/{nda['id']}/download", headers=headers_b)
    assert dl_b.status_code == 404

    # 2. Raw preview-file leaves placeholders intact in real DOCX
    pv_raw = await api_client.post(
        f"/api/v1/templates/{nda['id']}/preview-file",
        headers=headers_a,
        json={"output_format": "docx", "variables": {}},
    )
    assert pv_raw.status_code == 200
    assert pv_raw.content.startswith(b"PK\x03\x04")
    raw_doc = DocxDocument(io.BytesIO(pv_raw.content))
    raw_text = "\n".join(c.text for tbl in raw_doc.tables for r in tbl.rows for c in r.cells)
    assert "{{client_legal_name}}" in raw_text

    # 3. Preview-file with partial variable substitutes supplied key and keeps others visible
    pv_part = await api_client.post(
        f"/api/v1/templates/{nda['id']}/preview-file",
        headers=headers_a,
        json={"output_format": "docx", "variables": {"client_legal_name": "Preview Corp Ltd"}},
    )
    assert pv_part.status_code == 200
    part_doc = DocxDocument(io.BytesIO(pv_part.content))
    part_text = "\n".join(c.text for tbl in part_doc.tables for r in tbl.rows for c in r.cells)
    assert "Preview Corp Ltd" in part_text
    assert "{{governing_law}}" in part_text

    # 4. TipTap template supports both DOCX and PDF preview-file + download
    tt_res = await api_client.post(
        "/api/v1/templates",
        headers=headers_a,
        json={
            "name": "Quick Letter",
            "template_format": "tiptap",
            "content_json": {
                "type": "doc",
                "content": [
                    {
                        "type": "paragraph",
                        "content": [{"type": "text", "text": "Hello {{counterparty_name}}"}],
                    }
                ],
            },
        },
    )
    assert tt_res.status_code == 201
    tt_id = tt_res.json()["id"]
    tt_pdf = await api_client.get(
        f"/api/v1/templates/{tt_id}/download?format=pdf", headers=headers_a
    )
    assert tt_pdf.status_code == 200
    assert tt_pdf.content.startswith(b"%PDF-")


@pytest.mark.asyncio
async def test_template_duplicate_detection_layers_and_tenant_isolation(
    api_client: AsyncClient,
) -> None:
    token_a, org_a_id, _ = await _register_and_login(
        api_client, prefix="dup_a", org_name=f"Dup Org A {uuid.uuid4().hex[:6]}"
    )
    token_b, org_b_id, _ = await _register_and_login(
        api_client, prefix="dup_b", org_name=f"Dup Org B {uuid.uuid4().hex[:6]}"
    )
    headers_a = {"Authorization": f"Bearer {token_a}", "X-Organization-Id": org_a_id}
    headers_b = {"Authorization": f"Bearer {token_b}", "X-Organization-Id": org_b_id}
    docx_mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

    body_text = (
        "This Master Confidentiality Agreement is entered into between {{party_name}} "
        "and {{counterparty_name}} on {{effective_date}}. Each party shall protect all "
        "non public business, technical, financial, and customer records using reasonable "
        "security controls and disclose them solely for the permitted evaluation purpose."
    )
    docx_bytes = _make_docx_bytes(body_text)

    # 1. Initial upload succeeds
    r1 = await api_client.post(
        "/api/v1/templates/upload",
        headers=headers_a,
        data={"name": "Mutual Evaluation NDA"},
        files={"file": ("nda.docx", docx_bytes, docx_mime)},
    )
    assert r1.status_code == 201, r1.text

    # 2. Exact same DOCX under a different name -> 409 DUPLICATE_TEMPLATE_DETECTED
    r_dup_file = await api_client.post(
        "/api/v1/templates/upload",
        headers=headers_a,
        data={"name": "Completely Different Title"},
        files={"file": ("copy.docx", docx_bytes, docx_mime)},
    )
    assert r_dup_file.status_code == 409
    err = r_dup_file.json()["error"]
    assert err["code"] == "DUPLICATE_TEMPLATE_DETECTED"
    assert err["details"][0]["is_exact_file"] is True
    assert err["details"][0]["similarity_score"] == 1.0

    # 3. Uploading exact same DOCX in Org B succeeds (tenant isolation!)
    r_org_b = await api_client.post(
        "/api/v1/templates/upload",
        headers=headers_b,
        data={"name": "Mutual Evaluation NDA"},
        files={"file": ("nda.docx", docx_bytes, docx_mime)},
    )
    assert r_org_b.status_code == 201

    # 4. Near-identical text pasted in Create in Editor -> 409 content similarity match
    r_dup_text = await api_client.post(
        "/api/v1/templates",
        headers=headers_a,
        json={
            "name": "Partner Secrecy Draft",
            "template_format": "tiptap",
            "content_text": body_text,
            "content_html": f"<p>{body_text}</p>",
        },
    )
    assert r_dup_text.status_code == 409
    assert r_dup_text.json()["error"]["code"] == "DUPLICATE_TEMPLATE_DETECTED"

    # 5. Similar template name via check-duplicates endpoint
    chk = await api_client.post(
        "/api/v1/templates/check-duplicates",
        headers=headers_a,
        json={"name": "Mutual Evaluation NDA Copy", "content_text": "Short unrelated draft."},
    )
    assert chk.status_code == 200
    assert any(m["name"] == "Mutual Evaluation NDA" for m in chk.json())

    # 6. User can explicitly override with ignore_duplicate_warning=true
    r_override = await api_client.post(
        "/api/v1/templates/upload",
        headers=headers_a,
        data={"name": "Regional NDA Variant", "ignore_duplicate_warning": "true"},
        files={"file": ("nda_variant.docx", docx_bytes, docx_mime)},
    )
    assert r_override.status_code == 201


@pytest.mark.asyncio
async def test_signing_placement_counterparty_portal_logs_and_template_webdav(
    api_client: AsyncClient,
) -> None:
    token, org_id, _ = await _register_and_login(
        api_client, prefix="sigp", org_name=f"Portal Org {uuid.uuid4().hex[:6]}"
    )
    headers = {"Authorization": f"Bearer {token}", "X-Organization-Id": org_id}

    # 1. Seed sample template & test template WebDAV auto-versioning + logs
    seeded = (await api_client.post("/api/v1/templates/seed-samples", headers=headers)).json()
    nda = next(t for t in seeded if "Mutual Non Disclosure Agreement" in t["name"])

    t_wd = await api_client.post(f"/api/v1/templates/{nda['id']}/webdav-session", headers=headers)
    assert t_wd.status_code == 200, t_wd.text
    t_dav_path = "/api/v1/webdav/" + t_wd.json()["webdav_url"].split("/api/v1/webdav/")[1]
    updated_tpl_bytes = _make_docx_bytes(
        "Updated NDA between {{provider_legal_name}} and {{client_legal_name}} "
        "with {{new_custom_clause}}."
    )
    put_res = await api_client.put(t_dav_path, content=updated_tpl_bytes)
    assert put_res.status_code == 201, put_res.text

    nda_v2 = (await api_client.get(f"/api/v1/templates/{nda['id']}", headers=headers)).json()
    assert nda_v2["current_version"]["version_number"] == 2
    keys_v2 = {f["key"] for f in nda_v2["current_version"]["variables_schema"]}
    assert "new_custom_clause" in keys_v2

    t_logs = (await api_client.get(f"/api/v1/templates/{nda['id']}/logs", headers=headers)).json()
    t_actions = {ev["action"] for ev in t_logs}
    assert "template.webdav.opened" in t_actions
    assert "template.webdav.saved" in t_actions

    # 2. Create contract with footer mode, then edit to custom drag-and-drop placement boxes
    c_res = await api_client.post(
        "/api/v1/contracts",
        headers=headers,
        json={
            "title": "Portal Test Contract",
            "signing_placement_mode": "footer",
            "template_id": nda["id"],
            "template_variables": {
                "provider_legal_name": "Portal Org",
                "client_legal_name": "Acme Counterparty",
                "new_custom_clause": "Arbitration in Delaware",
            },
            "generate_draft_format": "docx",
        },
    )
    assert c_res.status_code == 201, c_res.text
    contract = c_res.json()
    assert contract["signing_placement_mode"] == "footer"

    custom_fields = [
        {
            "id": "f_int",
            "party_role": "internal",
            "field_type": "signature",
            "label": "Internal Signature",
            "page_number": 1,
            "x_pct": 10,
            "y_pct": 75,
            "width_pct": 26,
            "height_pct": 7,
            "required": True,
        },
        {
            "id": "f_cp",
            "party_role": "counterparty",
            "field_type": "signature",
            "label": "Counterparty Signature",
            "page_number": 1,
            "x_pct": 60,
            "y_pct": 75,
            "width_pct": 26,
            "height_pct": 7,
            "required": True,
        },
    ]
    patch_c = await api_client.patch(
        f"/api/v1/contracts/{contract['id']}",
        headers=headers,
        json={"signing_placement_mode": "custom", "signature_fields": custom_fields},
    )
    assert patch_c.status_code == 200
    assert patch_c.json()["signing_placement_mode"] == "custom"
    assert len(patch_c.json()["signature_fields"]) == 2

    # 3. DocuSign free sandbox adapter requires real credentials (never fakes envelope)
    ds_prov = await api_client.post(
        "/api/v1/signatures/providers",
        headers=headers,
        json={
            "provider_code": "docusign",
            "display_name": "DocuSign Demo Sandbox",
            "environment": "sandbox",
            "is_default": False,
        },
    )
    assert ds_prov.status_code == 201
    doc_id = contract["primary_document_id"]
    doc = (await api_client.get(f"/api/v1/documents/{doc_id}", headers=headers)).json()
    ds_send = await api_client.post(
        "/api/v1/signatures/requests",
        headers=headers,
        json={
            "contract_id": contract["id"],
            "document_version_id": doc["current_version_id"],
            "signature_provider_id": ds_prov.json()["id"],
            "title": "DocuSign Missing Creds Test",
            "participants": [
                {
                    "name": "Buyer",
                    "email": "buyer@acme.example",
                    "participant_type": "external",
                    "role": "signer",
                }
            ],
        },
    )
    assert ds_send.status_code == 422
    assert ds_send.json()["error"]["code"] == "DOCUSIGN_CREDENTIALS_MISSING"

    # 4. Send built-in Sandbox envelope with secure emailed links for both parties
    sbx_prov = await api_client.post(
        "/api/v1/signatures/providers",
        headers=headers,
        json={
            "provider_code": "sandbox",
            "display_name": "Built-in Sandbox Signer",
            "environment": "sandbox",
            "is_default": True,
        },
    )
    assert sbx_prov.status_code == 201
    send_res = await api_client.post(
        "/api/v1/signatures/requests",
        headers=headers,
        json={
            "contract_id": contract["id"],
            "document_version_id": doc["current_version_id"],
            "signature_provider_id": sbx_prov.json()["id"],
            "title": "Portal NDA Signing",
            "signing_order": "parallel",
            "participants": [
                {
                    "name": "Internal Rep",
                    "email": "rep@portalorg.example",
                    "participant_type": "internal",
                    "role": "signer",
                    "routing_order": 1,
                },
                {
                    "name": "Counterparty Exec",
                    "email": "exec@acme.example",
                    "participant_type": "external",
                    "role": "signer",
                    "routing_order": 2,
                },
            ],
        },
    )
    assert send_res.status_code == 201, send_res.text
    links = {lnk["party_role"]: lnk["signing_url"] for lnk in send_res.json()["signing_links"]}
    int_token = links["internal"].split("/sign/")[1]
    cp_token = links["counterparty"].split("/sign/")[1]

    # 5. Counterparty opens secure portal (NO auth header!)
    cp_view = await api_client.get(f"/api/v1/public/sign/{cp_token}")
    assert cp_view.status_code == 200
    body = cp_view.json()
    assert body["contract"]["title"] == "Portal Test Contract"
    field_editability = {f["id"]: f["editable"] for f in body["fields"]}
    assert field_editability == {"f_int": False, "f_cp": True}

    cp_doc = await api_client.get(f"/api/v1/public/sign/{cp_token}/document")
    assert cp_doc.status_code == 200
    assert cp_doc.content.startswith(b"PK\x03\x04")

    # 6. Counterparty verifies OTP, then signs -> partially_signed; Internal -> completed
    import re

    from sqlalchemy import select

    from app.modules.outbox.models import EmailLog

    assert (await api_client.post(f"/api/v1/public/sign/{cp_token}/otp/send")).status_code == 200
    async with async_session_factory() as otp_db:
        mail = (
            await otp_db.execute(
                select(EmailLog)
                .where(
                    EmailLog.recipient_email == "exec@acme.example",
                    EmailLog.template_key == "signing_otp",
                )
                .order_by(EmailLog.created_at.desc())
                .limit(1)
            )
        ).scalar_one()
        otp_code = re.search(r"(\d{6})", mail.subject).group(1)
    assert (
        await api_client.post(f"/api/v1/public/sign/{cp_token}/otp/verify", json={"code": otp_code})
    ).status_code == 200

    s1 = await api_client.post(
        f"/api/v1/public/sign/{cp_token}/complete",
        json={
            "signature_type": "typed",
            "typed_name": "Counterparty Exec",
            "consent_accepted": True,
        },
    )
    assert s1.status_code == 200
    assert s1.json()["envelope_status"] == "partially_signed"

    # Internal signer via emailed capability link also verifies OTP
    assert (await api_client.post(f"/api/v1/public/sign/{int_token}/otp/send")).status_code == 200
    async with async_session_factory() as otp_db2:
        mail2 = (
            await otp_db2.execute(
                select(EmailLog)
                .where(
                    EmailLog.recipient_email == "owner@clausen.test",
                    EmailLog.template_key == "signing_otp",
                )
                .order_by(EmailLog.created_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        if not mail2:
            mail2 = (
                await otp_db2.execute(
                    select(EmailLog)
                    .where(EmailLog.template_key == "signing_otp")
                    .order_by(EmailLog.created_at.desc())
                    .limit(1)
                )
            ).scalar_one()
        otp_code2 = re.search(r"(\d{6})", mail2.subject).group(1)
    assert (
        await api_client.post(f"/api/v1/public/sign/{int_token}/otp/verify", json={"code": otp_code2})
    ).status_code == 200

    s2 = await api_client.post(
        f"/api/v1/public/sign/{int_token}/complete",
        json={"signature_type": "typed", "typed_name": "Internal Rep", "consent_accepted": True},
    )
    assert s2.status_code == 200
    assert s2.json()["envelope_status"] == "completed"
    assert s2.json()["all_signed"] is True
    assert s2.json().get("post_sign_expires_at") is not None

    # 7. Verify enriched contract logs capture every actor & timestamp
    logs = (
        await api_client.get(f"/api/v1/contracts/{contract['id']}/timeline", headers=headers)
    ).json()
    actions = {ev["action"] for ev in logs}
    assert {
        "signature.request.sent",
        "signature.link_opened",
        "signature.signed",
        "signature.completed",
    } <= actions
    cp_sign_ev = next(
        ev
        for ev in logs
        if ev["action"] == "signature.signed" and ev["actor_email"] == "exec@acme.example"
    )
    assert cp_sign_ev["actor_type"] == "external_signer"
    assert cp_sign_ev["actor_name"] == "Counterparty Exec"
    assert cp_sign_ev["created_at"]
