import hashlib
import secrets

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.modules.templates.renderer import render_pdf_bytes
from tests.isolation.test_rbac_and_rls import _register_and_login


async def test_document_upload_versioning_diff_restore_and_comments(
    api_client: httpx.AsyncClient, monkeypatch
):
    monkeypatch.setattr(settings, "s3_public_endpoint_url", "http://minio:9000")
    token, org_id, _ = await _register_and_login(
        api_client, prefix="doceng", org_name=f"Doc Org {secrets.token_hex(3)}"
    )
    headers = {"Authorization": f"Bearer {token}", "X-Organization-Id": org_id}

    # Create a contract to attach the document to
    contract = await api_client.post(
        "/api/v1/contracts",
        headers=headers,
        json={"title": "NDA with Document Attachment"},
    )
    assert contract.status_code == 201
    contract_id = contract.json()["id"]

    # 1. Upload v1 PDF generated via ReportLab
    pdf_v1 = render_pdf_bytes(
        "Mutual Non-Disclosure Agreement",
        "Section 1. Confidentiality obligations last for two years.\nSection 2. Governing Law.",
    )
    sha_v1 = hashlib.sha256(pdf_v1).hexdigest()

    intent1 = await api_client.post(
        "/api/v1/documents/upload-intent",
        headers=headers,
        json={
            "title": "Mutual NDA Draft",
            "contract_id": contract_id,
            "filename": "mutual_nda_v1.pdf",
            "mime_type": "application/pdf",
            "file_size_bytes": len(pdf_v1),
            "sha256_checksum": sha_v1,
        },
    )
    assert intent1.status_code == 201, intent1.text
    i1 = intent1.json()

    async with httpx.AsyncClient(timeout=10.0) as s3_http:
        put_resp = await s3_http.put(
            i1["upload_url"],
            content=pdf_v1,
            headers=i1["headers"],
        )
        assert put_resp.status_code in (200, 204), put_resp.text

    fin1 = await api_client.post(
        f"/api/v1/documents/{i1['document_id']}/versions/{i1['version_id']}/finalize",
        headers=headers,
    )
    assert fin1.status_code == 200, fin1.text
    v1_data = fin1.json()
    assert v1_data["upload_status"] == "uploaded"
    assert v1_data["processing_status"] == "completed"
    assert v1_data["page_count"] == 1
    assert "two years" in (v1_data["extracted_text"] or "")

    # 2. Upload v2 with changed term
    pdf_v2 = render_pdf_bytes(
        "Mutual Non-Disclosure Agreement",
        "Section 1. Confidentiality obligations last for five years.\n"
        "Section 2. Governing Law.\nSection 3. Arbitration.",
    )
    sha_v2 = hashlib.sha256(pdf_v2).hexdigest()
    intent2 = await api_client.post(
        f"/api/v1/documents/{i1['document_id']}/versions/upload-intent",
        headers=headers,
        json={
            "filename": "mutual_nda_v2.pdf",
            "mime_type": "application/pdf",
            "file_size_bytes": len(pdf_v2),
            "sha256_checksum": sha_v2,
        },
    )
    assert intent2.status_code == 201
    i2 = intent2.json()
    async with httpx.AsyncClient(timeout=10.0) as s3_http:
        put_resp2 = await s3_http.put(
            i2["upload_url"],
            content=pdf_v2,
            headers=i2["headers"],
        )
        assert put_resp2.status_code in (200, 204)

    fin2 = await api_client.post(
        f"/api/v1/documents/{i1['document_id']}/versions/{i2['version_id']}/finalize",
        headers=headers,
    )
    assert fin2.status_code == 200
    assert fin2.json()["version_number"] == 2

    # 3. Compare v1 vs v2 redline diff
    diff = await api_client.get(
        f"/api/v1/documents/{i1['document_id']}/compare?from_version=1&to_version=2",
        headers=headers,
    )
    assert diff.status_code == 200
    assert diff.json()["additions"] >= 1
    assert diff.json()["deletions"] >= 1

    # 4. Restore v1 -> creates v3
    restored = await api_client.post(
        f"/api/v1/documents/{i1['document_id']}/versions/{i1['version_id']}/restore",
        headers=headers,
    )
    assert restored.status_code == 201
    assert restored.json()["version_number"] == 3
    assert restored.json()["source_type"] == "restore"

    # 5. Download URL works and matches v1 bytes
    dl = await api_client.get(
        f"/api/v1/documents/{i1['document_id']}/versions/{restored.json()['id']}/download-url",
        headers=headers,
    )
    assert dl.status_code == 200
    async with httpx.AsyncClient(timeout=10.0) as s3_http:
        got = await s3_http.get(dl.json()["download_url"])
        assert got.status_code == 200
        assert got.content == pdf_v1

    # 6. Comments & spatial annotations
    comment = await api_client.post(
        f"/api/v1/documents/{i1['document_id']}/versions/{restored.json()['id']}/comments",
        headers=headers,
        json={"body": "Please verify survival clause."},
    )
    assert comment.status_code == 201
    ann = await api_client.post(
        f"/api/v1/documents/{i1['document_id']}/versions/{restored.json()['id']}/annotations",
        headers=headers,
        json={
            "annotation_type": "highlight",
            "page_number": 1,
            "anchor_data": {"x": 10, "y": 40, "w": 120, "h": 14},
            "comment_id": comment.json()["id"],
        },
    )
    assert ann.status_code == 201


async def test_clauses_templates_preview_generate_and_rls(api_client: httpx.AsyncClient):
    token_a, org_a_id, _ = await _register_and_login(
        api_client, prefix="tmpla", org_name=f"Tmpl Org A {secrets.token_hex(3)}"
    )
    token_b, org_b_id, _ = await _register_and_login(
        api_client, prefix="tmplb", org_name=f"Tmpl Org B {secrets.token_hex(3)}"
    )
    headers_a = {"Authorization": f"Bearer {token_a}", "X-Organization-Id": org_a_id}
    headers_b = {"Authorization": f"Bearer {token_b}", "X-Organization-Id": org_b_id}

    # Create clause + version
    clause = await api_client.post(
        "/api/v1/clauses",
        headers=headers_a,
        json={
            "title": "Limitation of Liability",
            "category": "liability",
            "content_text": "Liability is capped at {{contract_value}} {{currency}}.",
        },
    )
    assert clause.status_code == 201
    assert "contract_value" in clause.json()["current_version"]["placeholders"]

    # Create counterparty & contract in Org A
    cp = await api_client.post(
        "/api/v1/counterparties",
        headers=headers_a,
        json={"legal_name": "Northstar Legal Tech"},
    )
    contract = await api_client.post(
        "/api/v1/contracts",
        headers=headers_a,
        json={
            "title": "Annual Platform License",
            "contract_value": 45000,
            "currency": "USD",
            "parties": [{"counterparty_id": cp.json()["id"], "party_role": "vendor"}],
        },
    )
    contract_id = contract.json()["id"]

    # Create TipTap template
    tmpl = await api_client.post(
        "/api/v1/templates",
        headers=headers_a,
        json={
            "name": "Standard License Template",
            "content_html": (
                "<h2>{{contract_title}}</h2>"
                "<p>Agreement {{contract_number}} with {{counterparty_name}} "
                "valued at {{contract_value}} {{currency}} governed by {{governing_law}}.</p>"
            ),
        },
    )
    assert tmpl.status_code == 201
    tmpl_id = tmpl.json()["id"]

    # Preview template bound to contract + custom var
    preview = await api_client.post(
        f"/api/v1/templates/{tmpl_id}/preview",
        headers=headers_a,
        json={"contract_id": contract_id, "variables": {"governing_law": "New York"}},
    )
    assert preview.status_code == 200
    assert "Northstar Legal Tech" in preview.json()["rendered_text"]
    assert "New York" in preview.json()["rendered_text"]
    assert preview.json()["missing_variables"] == []

    # Generate PDF & DOCX documents attached to the contract
    gen_pdf = await api_client.post(
        f"/api/v1/templates/{tmpl_id}/generate",
        headers=headers_a,
        json={
            "contract_id": contract_id,
            "output_format": "pdf",
            "variables": {"governing_law": "New York"},
        },
    )
    assert gen_pdf.status_code == 201, gen_pdf.text
    assert gen_pdf.json()["current_version"]["source_type"] == "template_gen"
    assert "Northstar Legal Tech" in (gen_pdf.json()["current_version"]["extracted_text"] or "")

    gen_docx = await api_client.post(
        f"/api/v1/templates/{tmpl_id}/generate",
        headers=headers_a,
        json={
            "contract_id": contract_id,
            "output_format": "docx",
            "variables": {"governing_law": "New York"},
        },
    )
    assert gen_docx.status_code == 201
    assert "Northstar Legal Tech" in (gen_docx.json()["current_version"]["extracted_text"] or "")

    # Cross-tenant check & RLS check
    assert (
        await api_client.get(f"/api/v1/templates/{tmpl_id}", headers=headers_b)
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
            rows = (
                (
                    await conn.execute(
                        text("SELECT id FROM templates WHERE id = :tid"), {"tid": tmpl_id}
                    )
                )
                .scalars()
                .all()
            )
            assert rows == []
    finally:
        await app_engine.dispose()
