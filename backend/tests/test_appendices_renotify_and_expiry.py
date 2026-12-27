"""Verify appendices persistence, renotify, LibreOffice PDF build, and post-sign expiry."""

import io
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from pypdf import PdfReader
from reportlab.pdfgen import canvas
from sqlalchemy import select

from app.core.database import async_session_factory
from app.modules.outbox.models import EmailLog
from app.modules.signatures.models import SignatureParticipant
from tests.isolation.test_rbac_and_rls import _register_and_login


def _make_pdf(text: str) -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf)
    c.drawString(72, 720, text)
    c.showPage()
    c.save()
    return buf.getvalue()


@pytest.mark.asyncio
async def test_appendices_renotify_and_post_sign_expiry(api_client: httpx.AsyncClient):
    import re

    tok_jwt, org_id, _ = await _register_and_login(
        api_client, prefix="append_test", org_name=f"Append Test Org {uuid.uuid4().hex[:6]}"
    )
    headers = {"Authorization": f"Bearer {tok_jwt}", "X-Organization-Id": org_id}
    me = (await api_client.get("/api/v1/auth/me", headers=headers)).json()
    my_user_id = me["user"]["id"]
    my_email = me["user"]["email"]

    # 1. Create contract
    cats = (await api_client.get("/api/v1/contracts/categories", headers=headers)).json()
    contract = (
        await api_client.post(
            "/api/v1/contracts",
            headers=headers,
            json={
                "title": "Appendices Test MSA",
                "category_id": cats[0]["id"],
                "currency": "USD",
                "contract_value": 25000,
            },
        )
    ).json()
    cid = contract["id"]

    # 2. Upload main agreement PDF + 2 supporting PDFs (1 included as appendix, 1 excluded)
    main_pdf = _make_pdf("MAIN AGREEMENT BODY")
    app_pdf = _make_pdf("APPENDIX SCHEDULE A")
    excluded_pdf = _make_pdf("INTERNAL NOTE EXCLUDED")
    stamp_pdf = _make_pdf("STAMP PAPER PAGE ONE")

    from app.core.deps import TenantContext
    from app.modules.auth.models import User
    from app.modules.documents import service as doc_service
    from app.modules.organizations.models import Organization, OrganizationMembership

    async def _upload(filename: str, data: bytes, doc_type: str) -> str:
        async with async_session_factory() as db:
            u = await db.get(User, uuid.UUID(my_user_id))
            org = await db.get(Organization, uuid.UUID(org_id))
            mem = (
                await db.execute(
                    select(OrganizationMembership).where(
                        OrganizationMembership.organization_id == org.id,
                        OrganizationMembership.user_id == u.id,
                    )
                )
            ).scalar_one()
            ctx = TenantContext(
                user_id=u.id,
                organization_id=org.id,
                membership_id=mem.id,
                session_id=uuid.uuid4(),
                is_owner=bool(mem.is_owner),
                user=u,
                organization=org,
                membership=mem,
                ip_address="127.0.0.1",
                user_agent="pytest",
                request_id=None,
            )
            doc, _ = await doc_service.create_system_document(
                db,
                ctx=ctx,
                title=filename,
                filename=filename,
                mime_type="application/pdf",
                data=data,
                document_type=doc_type,
                contract_id=uuid.UUID(cid),
                source_type="upload",
            )
            await db.commit()
            return str(doc.id)

    main_doc_id = await _upload("main.pdf", main_pdf, "contract_draft")
    app_doc_id = await _upload("appendix_a.pdf", app_pdf, "supporting_document")
    await _upload("excluded.pdf", excluded_pdf, "supporting_document")

    await api_client.patch(
        f"/api/v1/contracts/{cid}",
        headers=headers,
        json={"primary_document_id": main_doc_id},
    )

    sp = await api_client.post(
        f"/api/v1/contracts/{cid}/stamp-paper/upload",
        headers=headers,
        files={"file": ("stamp.pdf", stamp_pdf, "application/pdf")},
    )
    assert sp.status_code == 201, sp.text

    # 3. Persist appendix order & authoritative flag
    put_res = await api_client.put(
        f"/api/v1/contracts/{cid}/appendices",
        headers=headers,
        json={"document_ids": [app_doc_id], "authoritative_merged_pdf": True},
    )
    assert put_res.status_code == 200, put_res.text
    assert put_res.json()["authoritative_merged_pdf"] is True
    assert [a["document_id"] for a in put_res.json()["appendices"]] == [app_doc_id]

    get_res = await api_client.get(f"/api/v1/contracts/{cid}/appendices", headers=headers)
    assert get_res.status_code == 200
    assert get_res.json()["authoritative_merged_pdf"] is True

    # 4. Build combined PDF -> Stamp (1) + Main (2) + Appendix A (3); excluded PDF absent
    build_res = await api_client.post(
        f"/api/v1/contracts/{cid}/final-agreement/build", headers=headers
    )
    assert build_res.status_code == 201, build_res.text
    assert build_res.json()["page_count"] == 3
    assert build_res.json()["appendix_count"] == 1

    # Verify PDF bytes ordering directly from object storage
    from app.modules.documents.models import DocumentVersion

    async with async_session_factory() as db:
        out_ver = await db.get(DocumentVersion, uuid.UUID(build_res.json()["version_id"]))
        assert out_ver is not None
        raw_combined = doc_service._read_s3_object(out_ver.storage_bucket, out_ver.storage_key)
    reader = PdfReader(io.BytesIO(raw_combined))
    texts = [p.extract_text() or "" for p in reader.pages]
    assert "STAMP PAPER PAGE ONE" in texts[0]
    assert "MAIN AGREEMENT BODY" in texts[1]
    assert "APPENDIX SCHEDULE A" in texts[2]
    assert all("INTERNAL NOTE EXCLUDED" not in t for t in texts)

    # 5. Create approval request & test POST /approvals/{id}/renotify
    appr = await api_client.post(
        f"/api/v1/contracts/{cid}/approvals",
        headers=headers,
        json={
            "title": "Legal Review",
            "review_type": "review",
            "approval_mode": "single",
            "approver_user_ids": [my_user_id],
        },
    )
    assert appr.status_code == 201, appr.text
    appr_id = appr.json()["id"]

    renotify = await api_client.post(f"/api/v1/approvals/{appr_id}/renotify", headers=headers)
    assert renotify.status_code == 200, renotify.text
    assert renotify.json()["count"] == 1

    # Decide approval -> renotify must now reject cleanly (422)
    dec = await api_client.post(
        f"/api/v1/approvals/{appr_id}/decide",
        headers=headers,
        json={"decision": "approved", "comments": "Looks good"},
    )
    assert dec.status_code == 200, dec.text
    closed_renotify = await api_client.post(
        f"/api/v1/approvals/{appr_id}/renotify", headers=headers
    )
    assert closed_renotify.status_code == 422

    # 6. Send signature request, verify OTP, sign, check post_sign_expires_at & 410 enforcement
    docs_list = (
        await api_client.get(f"/api/v1/documents?contract_id={cid}", headers=headers)
    ).json()
    main_doc = next(d for d in docs_list["items"] if d["id"] == main_doc_id)
    sig_res = await api_client.post(
        "/api/v1/signatures/requests",
        headers=headers,
        json={
            "contract_id": cid,
            "document_version_id": main_doc["current_version_id"],
            "title": "Sign Test",
            "signing_order": "sequential",
            "participants": [
                {
                    "name": "Internal Signer",
                    "email": my_email,
                    "participant_type": "internal",
                    "role": "signer",
                    "routing_order": 1,
                }
            ],
        },
    )
    assert sig_res.status_code == 201, sig_res.text
    tok = sig_res.json()["signing_links"][0]["signing_url"].rsplit("/", 1)[-1]

    # Internal signer MUST verify OTP
    assert (await api_client.post(f"/api/v1/public/sign/{tok}/otp/send")).status_code == 200
    async with async_session_factory() as db:
        mail = (
            await db.execute(
                select(EmailLog)
                .where(EmailLog.template_key == "signing_otp")
                .order_by(EmailLog.created_at.desc())
                .limit(1)
            )
        ).scalar_one()
        otp_code = re.search(r"(\d{6})", mail.subject).group(1)
    assert (
        await api_client.post(f"/api/v1/public/sign/{tok}/otp/verify", json={"code": otp_code})
    ).status_code == 200

    signed = await api_client.post(
        f"/api/v1/public/sign/{tok}/complete",
        json={"signature_type": "typed", "typed_name": "Internal Signer", "consent_accepted": True},
    )
    assert signed.status_code == 200, signed.text
    assert signed.json()["post_sign_expires_at"] is not None

    # Simulate post-sign 5-minute expiration passing
    async with async_session_factory() as db:
        part = (
            await db.execute(
                select(SignatureParticipant).where(
                    SignatureParticipant.signature_request_id == sig_res.json()["id"]
                )
            )
        ).scalar_one()
        part.post_sign_expires_at = datetime.now(UTC) - timedelta(seconds=1)
        await db.commit()

    expired = await api_client.get(f"/api/v1/public/sign/{tok}")
    assert expired.status_code == 410
    assert expired.json()["error"]["code"] == "SIGNING_SESSION_EXPIRED"

    # Verify audit trail includes approval.renotified & contract.appendices.updated
    timeline = (
        await api_client.get(f"/api/v1/contracts/{cid}/timeline", headers=headers)
    ).json()
    actions = {ev["action"] for ev in timeline}
    assert "approval.renotified" in actions
    assert "contract.appendices.updated" in actions
