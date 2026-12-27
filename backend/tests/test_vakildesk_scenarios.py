import io
import re
import uuid

import pytest
from httpx import AsyncClient
from pypdf import PdfReader
from reportlab.lib.pagesizes import LETTER
from reportlab.pdfgen import canvas
from sqlalchemy import select

from app.core.database import async_session_factory
from app.modules.outbox.models import EmailLog
from tests.isolation.test_rbac_and_rls import _register_and_login


def _make_pdf_bytes(text: str) -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=LETTER)
    c.drawString(72, 720, text)
    c.showPage()
    c.save()
    return buf.getvalue()


@pytest.mark.asyncio
async def test_vakildesk_scenarios_stamps_summary_otp_and_stop(
    api_client: AsyncClient,
) -> None:
    tok, org_id, _ = await _register_and_login(
        api_client, prefix="vd_own", org_name=f"VakilDesk Org {uuid.uuid4().hex[:6]}"
    )
    hdrs = {"Authorization": f"Bearer {tok}", "X-Organization-Id": org_id}
    me = (
        await api_client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {tok}"})
    ).json()["user"]

    # Create counterparty & authorized signatory contact
    cp = (
        await api_client.post(
            "/api/v1/counterparties",
            headers=hdrs,
            json={"legal_name": "Meridian Partners Pvt Ltd", "organization_type": "vendor"},
        )
    ).json()
    contact = await api_client.post(
        f"/api/v1/counterparties/{cp['id']}/contacts",
        headers=hdrs,
        json={
            "full_name": "Priya Mehta",
            "email": "priya@example.com",
            "phone": "+919876543210",
            "is_authorized_signatory": True,
        },
    )
    assert contact.status_code == 201, contact.text

    # Create contract
    contract = (
        await api_client.post(
            "/api/v1/contracts",
            headers=hdrs,
            json={
                "title": "Master Services Agreement",
                "contract_value": 150000,
                "currency": "INR",
                "parties": [
                    {"counterparty_id": cp["id"], "party_role": "vendor", "is_primary": True}
                ],
            },
        )
    ).json()
    cid = contract["id"]

    # Upload main agreement PDF & supporting document PDF (kept strictly separate!)
    main_pdf = _make_pdf_bytes(
        "MAIN_AGREEMENT_BODY_TOKEN Confidentiality and payment terms USD 150000."
    )
    supp_pdf = _make_pdf_bytes("SUPPORTING_DOC_MUST_NOT_MERGE certificate annexure.")
    stamp_pdf = _make_pdf_bytes("STAMP_PAPER_PAGE_ONE_TOKEN Non-Judicial Stamp Paper Rs 100.")

    # Seed main & supporting PDFs directly in storage so real PDF bytes are verified.
    from app.core.deps import TenantContext
    from app.modules.auth.models import User
    from app.modules.documents import service as doc_service
    from app.modules.organizations.models import Organization, OrganizationMembership

    async with async_session_factory() as db:
        u = await db.get(User, uuid.UUID(me["id"]))
        org = await db.get(Organization, uuid.UUID(org_id))
        m = (
            await db.execute(
                select(OrganizationMembership).where(
                    OrganizationMembership.organization_id == org.id,
                    OrganizationMembership.user_id == u.id,
                )
            )
        ).scalar_one()
        sys_ctx = TenantContext(
            user=u,
            user_id=u.id,
            session_id=uuid.uuid4(),
            organization=org,
            organization_id=org.id,
            membership=m,
            membership_id=m.id,
            is_owner=bool(m.is_owner),
            ip_address=None,
            user_agent="pytest",
            request_id="pytest-vakildesk",
        )
        main_doc, main_ver = await doc_service.create_system_document(
            db,
            ctx=sys_ctx,
            title="Main Agreement",
            filename="main_agreement.pdf",
            mime_type="application/pdf",
            data=main_pdf,
            document_type="contract_draft",
            contract_id=uuid.UUID(cid),
            source_type="upload",
        )
        await doc_service.create_system_document(
            db,
            ctx=sys_ctx,
            title="ISO Certificate",
            filename="iso_cert.pdf",
            mime_type="application/pdf",
            data=supp_pdf,
            document_type="supporting_document",
            contract_id=uuid.UUID(cid),
            source_type="upload",
        )
        await db.commit()
        main_doc_id, main_ver_id = str(main_doc.id), str(main_ver.id)

    # Set primary doc
    await api_client.patch(
        f"/api/v1/contracts/{cid}", headers=hdrs, json={"primary_document_id": main_doc_id}
    )

    # Scenario D: Per-version AI summary generation & persistence
    sum_res = await api_client.post(
        f"/api/v1/documents/{main_doc_id}/versions/{main_ver_id}/summary?force=true",
        headers=hdrs,
    )
    assert sum_res.status_code == 200, sum_res.text
    assert sum_res.json()["ai_summary_status"] == "completed"
    assert "v1" in sum_res.json()["ai_summary"]

    # Scenario E: Invalid stamp paper rejected with 422
    bad_sp = await api_client.post(
        f"/api/v1/contracts/{cid}/stamp-paper/upload",
        headers=hdrs,
        files={"file": ("fake.pdf", b"not a real pdf", "application/pdf")},
    )
    assert bad_sp.status_code == 422
    assert bad_sp.json()["error"]["code"] == "INVALID_STAMP_PAPER_PDF"

    # Valid stamp paper PDF uploaded
    good_sp = await api_client.post(
        f"/api/v1/contracts/{cid}/stamp-paper/upload",
        headers=hdrs,
        files={"file": ("stamp_100.pdf", stamp_pdf, "application/pdf")},
    )
    assert good_sp.status_code == 201, good_sp.text
    assert good_sp.json()["page_count"] == 1

    # Scenario C & G: Initiate Review (left stamp) + Approval (right stamp) bound to main_ver_id
    rev_req = await api_client.post(
        f"/api/v1/contracts/{cid}/approvals",
        headers=hdrs,
        json={
            "title": "Legal Review",
            "review_type": "review",
            "document_version_id": main_ver_id,
            "approval_mode": "single",
            "approver_user_ids": [me["id"]],
        },
    )
    assert rev_req.status_code == 201
    await api_client.post(
        f"/api/v1/approvals/{rev_req.json()['id']}/decide",
        headers=hdrs,
        json={"decision": "approved", "comments": "Clauses look balanced."},
    )

    app_req = await api_client.post(
        f"/api/v1/contracts/{cid}/approvals",
        headers=hdrs,
        json={
            "title": "Final Approval",
            "review_type": "approval",
            "document_version_id": main_ver_id,
            "approval_mode": "single",
            "approver_user_ids": [me["id"]],
        },
    )
    assert app_req.status_code == 201
    await api_client.post(
        f"/api/v1/approvals/{app_req.json()['id']}/decide",
        headers=hdrs,
        json={"decision": "approved", "comments": "Approved for signing."},
    )

    # Scenario E & F: Build final agreement PDF -> stamp paper MUST be page 1,
    # supporting doc MUST NOT appear!
    built = await api_client.post(f"/api/v1/contracts/{cid}/final-agreement/build", headers=hdrs)
    assert built.status_code == 201, built.text
    assert built.json()["has_stamp_paper"] is True
    assert built.json()["page_count"] == 2  # stamp page + main agreement

    async with async_session_factory() as db:
        from app.modules.documents.models import DocumentVersion

        out_ver = await db.get(DocumentVersion, uuid.UUID(built.json()["version_id"]))
        pdf_bytes = doc_service._read_s3_object(out_ver.storage_bucket, out_ver.storage_key)

    reader = PdfReader(io.BytesIO(pdf_bytes))
    assert "STAMP_PAPER_PAGE_ONE_TOKEN" in (reader.pages[0].extract_text() or "")
    full_text = "\n".join(p.extract_text() or "" for p in reader.pages)
    assert "MAIN_AGREEMENT_BODY_TOKEN" in full_text
    assert "SUPPORTING_DOC_MUST_NOT_MERGE" not in full_text

    # Scenario A: Counterparty OTP enforcement on external signing link
    sig = await api_client.post(
        "/api/v1/signatures/requests",
        headers=hdrs,
        json={
            "contract_id": cid,
            "document_version_id": main_ver_id,
            "title": "MSA Execution",
            "participants": [
                {
                    "name": "Priya Mehta",
                    "email": "priya@example.com",
                    "participant_type": "external",
                    "role": "signer",
                }
            ],
        },
    )
    assert sig.status_code == 201, sig.text
    signing_url = sig.json()["signing_links"][0]["signing_url"]
    raw_token = signing_url.rstrip("/").split("/")[-1]

    # Attempting to sign without OTP fails with 403 OTP_REQUIRED
    no_otp = await api_client.post(
        f"/api/v1/public/sign/{raw_token}/complete",
        json={"signature_type": "typed", "typed_name": "Priya Mehta", "consent_accepted": True},
    )
    assert no_otp.status_code == 403
    assert no_otp.json()["error"]["code"] == "OTP_REQUIRED"

    # Send OTP -> read code from EmailLog -> verify -> sign succeeds!
    otp_send = await api_client.post(f"/api/v1/public/sign/{raw_token}/otp/send")
    assert otp_send.status_code == 200
    async with async_session_factory() as db:
        mail = (
            await db.execute(
                select(EmailLog)
                .where(
                    EmailLog.recipient_email == "priya@example.com",
                    EmailLog.template_key == "signing_otp",
                )
                .order_by(EmailLog.created_at.desc())
                .limit(1)
            )
        ).scalar_one()
        m = re.search(r"(\d{6})", mail.subject)
        assert m, f"No 6-digit OTP in subject: {mail.subject}"
        otp_code = m.group(1)

    bad_otp = await api_client.post(
        f"/api/v1/public/sign/{raw_token}/otp/verify", json={"code": "000000"}
    )
    if otp_code != "000000":
        assert bad_otp.status_code == 422

    ok_otp = await api_client.post(
        f"/api/v1/public/sign/{raw_token}/otp/verify", json={"code": otp_code}
    )
    assert ok_otp.status_code == 200
    assert ok_otp.json()["verified"] is True

    signed_ok = await api_client.post(
        f"/api/v1/public/sign/{raw_token}/complete",
        json={"signature_type": "typed", "typed_name": "Priya Mehta", "consent_accepted": True},
    )
    assert signed_ok.status_code == 200, signed_ok.text

    # Scenario H: Stop contract preserves docs, versions & audit trail
    stopped = await api_client.post(
        f"/api/v1/contracts/{cid}/stop",
        headers=hdrs,
        json={"reason": "Commercial priorities changed"},
    )
    assert stopped.status_code == 200
    assert stopped.json()["stopped_at"] is not None
    assert stopped.json()["stop_reason"] == "Commercial priorities changed"

    docs_after = (await api_client.get(f"/api/v1/documents?contract_id={cid}", headers=hdrs)).json()
    assert len(docs_after["items"]) >= 3  # main + supporting + stamp paper (+ final/signed)

    tl = (await api_client.get(f"/api/v1/contracts/{cid}/timeline", headers=hdrs)).json()
    actions = {e["action"] for e in tl}
    assert "document.stamp_paper.uploaded" in actions
    assert "document.final_agreement.built" in actions
    assert "signature.otp_sent" in actions
    assert "signature.otp_verified" in actions
    assert "contract.stopped" in actions
