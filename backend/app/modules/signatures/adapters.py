import base64
import hashlib
import hmac
import html
import io
from dataclasses import dataclass
from typing import Any, Protocol

import httpx
from reportlab.lib import colors
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import (
    HRFlowable,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)
from reportlab.platypus import Image as RLImage

from app.core.exceptions import AppError
from app.core.security import uuid7
from app.modules.templates.renderer import render_pdf_bytes


@dataclass
class EnvelopeCreatedResult:
    provider_envelope_id: str
    status: str = "sent"
    raw_response: dict[str, Any] | None = None


class SignatureProviderAdapter(Protocol):
    provider_code: str

    def create_envelope(
        self, title: str, participants: list[dict[str, Any]]
    ) -> EnvelopeCreatedResult: ...

    def verify_webhook(self, headers: dict[str, str], raw_body: bytes, secret: str) -> bool: ...

    def generate_signed_pdf(
        self, title: str, original_text: str, signers: list[str], is_sandbox: bool
    ) -> tuple[bytes, bytes]: ...


def render_executed_signature_packet_pdf(
    *,
    title: str,
    contract_number: str,
    original_text: str,
    participants_summary: list[dict[str, Any]],
    placement_mode: str,
    is_sandbox: bool,
) -> tuple[bytes, bytes]:
    """Generate a formatted signed PDF copy + separate audit certificate PDF.

    Embeds drawn PNG signature images when provided, along with signer name,
    email, party side, timestamp, and IP address.
    """
    banner = (
        "SANDBOX / NON-BINDING TEST SIGNATURE — NOT LEGALLY VALID"
        if is_sandbox
        else "DIGITALLY EXECUTED AGREEMENT"
    )

    def _build_sig_table(styles) -> Table:
        rows = [["Party", "Signer", "Signature", "Signed At / IP"]]
        for p in participants_summary:
            sig_data = p.get("signature_data") or {}
            sig_cell: Any = Paragraph(
                html.escape(str(sig_data.get("typed_name") or p["name"])), styles["Italic"]
            )
            img_url = sig_data.get("signature_image_data") or ""
            if isinstance(img_url, str) and img_url.startswith("data:image/png;base64,"):
                try:
                    raw = base64.b64decode(img_url.split(",", 1)[1])
                    sig_cell = RLImage(io.BytesIO(raw), width=110, height=34)
                except Exception:
                    pass
            party_label = (
                "Internal Party" if p.get("participant_type") == "internal" else "Counterparty"
            )
            signed_at_s = html.escape(str(p.get("signed_at") or ""))
            ip_s = html.escape(str(sig_data.get("ip_address") or "n/a"))
            meta_txt = f"{signed_at_s}<br/>IP: {ip_s}"
            signer_email_s = html.escape(p["email"])
            rows.append(
                [
                    Paragraph(f"<b>{party_label}</b>", styles["Normal"]),
                    Paragraph(
                        f"{html.escape(p['name'])}<br/>"
                        f"<font size='8' color='#555555'>{signer_email_s}</font>",
                        styles["Normal"],
                    ),
                    sig_cell,
                    Paragraph(f"<font size='8'>{meta_txt}</font>", styles["Normal"]),
                ]
            )
        tbl = Table(rows, colWidths=[90, 145, 130, 135])
        tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#F4F2EE")),
                    ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CFCBC4")),
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 6),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                    ("TOPPADDING", (0, 0), (-1, -1), 6),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ]
            )
        )
        return tbl

    # 1. Executed agreement PDF
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=LETTER, title=f"{title} (Signed)")
    styles = getSampleStyleSheet()
    story: list[Any] = [
        Paragraph(f"<font size='8' color='#666666'>{banner}</font>", styles["Normal"]),
        Spacer(1, 4),
        Paragraph(html.escape(f"{contract_number} — {title}"), styles["Title"]),
        HRFlowable(width="100%", thickness=0.75, color=colors.HexColor("#262422")),
        Spacer(1, 10),
    ]
    for line in (original_text or title).splitlines():
        cleaned = line.strip()
        if cleaned:
            story.append(Paragraph(html.escape(cleaned), styles["Normal"]))
            story.append(Spacer(1, 3))
        else:
            story.append(Spacer(1, 6))
    story.extend(
        [
            Spacer(1, 18),
            HRFlowable(width="100%", thickness=0.5, color=colors.HexColor("#BFBAB0")),
            Spacer(1, 6),
            Paragraph(
                f"<b>Executed Signatures</b> (placement: {html.escape(placement_mode)})",
                styles["Heading3"],
            ),
            Spacer(1, 6),
            _build_sig_table(styles),
        ]
    )
    doc.build(story)
    signed_pdf = buf.getvalue()

    # 2. Certificate PDF
    cbuf = io.BytesIO()
    cdoc = SimpleDocTemplate(cbuf, pagesize=LETTER, title=f"{title} — Audit Certificate")
    cstory: list[Any] = [
        Paragraph("Clausen Signature Certificate", styles["Title"]),
        Paragraph(f"<font size='9' color='#555555'>{banner}</font>", styles["Normal"]),
        Spacer(1, 12),
        Paragraph(
            f"<b>Contract:</b> {html.escape(contract_number)} — {html.escape(title)}<br/>"
            f"<b>Signing Placement:</b> {html.escape(placement_mode)}",
            styles["Normal"],
        ),
        Spacer(1, 12),
        _build_sig_table(styles),
    ]
    cdoc.build(cstory)
    return signed_pdf, cbuf.getvalue()


class SandboxSignatureAdapter:
    """Built-in zero-cost simulator with real portal links, signatures & certificates."""

    provider_code = "sandbox"

    def create_envelope(
        self, title: str, participants: list[dict[str, Any]]
    ) -> EnvelopeCreatedResult:
        return EnvelopeCreatedResult(
            provider_envelope_id=f"sbx_env_{uuid7().hex[:16]}", status="sent"
        )

    def verify_webhook(self, headers: dict[str, str], raw_body: bytes, secret: str) -> bool:
        sig = headers.get("x-signature-hmac") or headers.get("X-Signature-HMAC")
        if not sig or not secret:
            return True
        expected = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
        return hmac.compare_digest(sig, expected)

    def generate_signed_pdf(
        self, title: str, original_text: str, signers: list[str], is_sandbox: bool
    ) -> tuple[bytes, bytes]:
        banner = (
            "SANDBOX / NON-BINDING TEST SIGNATURE — NOT LEGALLY VALID"
            if is_sandbox
            else "DIGITALLY EXECUTED DOCUMENT"
        )
        signed_body = f"[{banner}]\n\n{original_text or title}\n\nSigned By: {', '.join(signers)}"
        cert_body = (
            f"Signature Audit Certificate\n"
            f"Mode: {banner}\n"
            f"Document: {title}\n"
            f"Signers: {', '.join(signers)}\n"
        )
        return (
            render_pdf_bytes(f"{title} (Signed)", signed_body),
            render_pdf_bytes(f"{title} — Audit Certificate", cert_body),
        )


class DocuSignSandboxAdapter(SandboxSignatureAdapter):
    """Real DocuSign eSignature REST API v2.1 adapter (free Developer Sandbox: demo.docusign.net).

    Requires encrypted tenant credentials (or provider settings) containing:
    - `account_id`: DocuSign API Account ID
    - `access_token`: OAuth 2.0 Bearer access token
    - `base_url`: Optional (defaults to https://demo.docusign.net/restapi)
    """

    provider_code = "docusign"

    async def create_remote_envelope(
        self,
        *,
        title: str,
        document_bytes: bytes,
        document_name: str,
        participants: list[dict[str, Any]],
        signature_fields: list[dict[str, Any]],
        credentials: dict[str, Any],
        embedded: bool = True,
        signing_placement_mode: str = "footer",
    ) -> EnvelopeCreatedResult:
        account_id = (credentials.get("account_id") or "").strip()
        access_token = (credentials.get("access_token") or "").strip()
        base_url = (credentials.get("base_url") or "https://demo.docusign.net/restapi").rstrip("/")
        if not account_id or not access_token:
            raise AppError(
                "DocuSign credentials missing. Save your free developer sandbox account_id "
                "and access_token in Settings → Integrations before sending via DocuSign.",
                code="DOCUSIGN_CREDENTIALS_MISSING",
                status_code=422,
            )

        ext = document_name.rsplit(".", 1)[-1].lower() if "." in document_name else "pdf"

        # Inspect real PDF page dimensions (including /Rotate) so auto-footer and custom
        # coordinates match the exact oriented PDF pages rendered in the placement editor.
        page_sizes: list[tuple[float, float]] = [(612.0, 792.0)]
        if ext == "pdf" and document_bytes.startswith(b"%PDF-"):
            try:
                from pypdf import PdfReader

                reader = PdfReader(io.BytesIO(document_bytes))
                if reader.pages:
                    computed_sizes: list[tuple[float, float]] = []
                    for pg in reader.pages:
                        box = pg.cropbox if getattr(pg, "cropbox", None) else pg.mediabox
                        pw = float(box.width or 612.0)
                        ph = float(box.height or 792.0)
                        rot = int(getattr(pg, "rotation", 0) or 0) % 360
                        if rot in (90, 270):
                            pw, ph = ph, pw
                        computed_sizes.append((pw, ph))
                    page_sizes = computed_sizes
            except Exception:
                pass

        signers_payload = []
        for idx, p in enumerate(participants, start=1):
            role = "internal" if p.get("participant_type") == "internal" else "counterparty"
            role_fields = [f for f in signature_fields if f.get("party_role") == role]
            tabs: dict[str, list[dict[str, str]]] = {}

            if signing_placement_mode == "footer":
                # Auto-place compact signHereTabs in the footer of EVERY page (1..N),
                # including 30+ page agreements, so signers NEVER have to drag boxes.
                for page_no, (pw, ph) in enumerate(page_sizes, start=1):
                    x_pt = 48 if role == "internal" else max(120, int(pw - 185))
                    y_pt = max(24, int(ph - 76))
                    tabs.setdefault("signHereTabs", []).append(
                        {
                            "documentId": "1",
                            "pageNumber": str(page_no),
                            "xPosition": str(x_pt),
                            "yPosition": str(y_pt),
                            "optional": "false",
                            "scaleValue": "0.75",
                        }
                    )
            else:
                # Strict custom placement mode: NEVER silently auto-place footer tabs.
                # Require at least one placed field for this signer's role.
                if not role_fields:
                    role_label = "Internal Party" if role == "internal" else "Counterparty"
                    raise AppError(
                        f"Custom signing mode requires at least one placed signature box "
                        f"for {role_label}. Open Signing Placement to add it before sending.",
                        code="SIGNATURE_FIELDS_MISSING",
                        status_code=422,
                    )
                for f in role_fields:
                    ftype = f.get("field_type", "signature")
                    page_no = max(1, min(len(page_sizes), int(f.get("page_number", 1))))
                    pw, ph = page_sizes[page_no - 1]
                    x_pt = str(max(10, round((float(f.get("x_pct", 10)) / 100.0) * pw)))
                    y_pt = str(max(10, round((float(f.get("y_pct", 80)) / 100.0) * ph)))
                    tab: dict[str, str] = {
                        "documentId": "1",
                        "pageNumber": str(page_no),
                        "xPosition": x_pt,
                        "yPosition": y_pt,
                        "optional": "false",
                    }
                    if ftype == "date":
                        tabs.setdefault("dateSignedTabs", []).append(tab)
                    elif ftype == "name":
                        tabs.setdefault("fullNameTabs", []).append(tab)
                    else:
                        tab["scaleValue"] = "0.8"
                        tabs.setdefault("signHereTabs", []).append(tab)

            signer_obj: dict[str, Any] = {
                "email": p["email"],
                "name": p["name"],
                "recipientId": str(idx),
                "routingOrder": str(p.get("routing_order", idx)),
            }
            if embedded:
                signer_obj["clientUserId"] = f"clausen-{idx}"
            if tabs:
                signer_obj["tabs"] = tabs
            signers_payload.append(signer_obj)

        envelope_body = {
            "emailSubject": f"Please sign: {title}",
            "documents": [
                {
                    "documentBase64": base64.b64encode(document_bytes).decode("ascii"),
                    "name": document_name,
                    "fileExtension": ext,
                    "documentId": "1",
                }
            ],
            "recipients": {"signers": signers_payload},
            "status": "sent",
        }
        url = f"{base_url}/v2.1/accounts/{account_id}/envelopes"
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(
                url,
                headers={"Authorization": f"Bearer {access_token}"},
                json=envelope_body,
            )
            if resp.status_code == 401:
                raise AppError(
                    "DocuSign sandbox token expired. Reconnect DocuSign in Integrations.",
                    code="DOCUSIGN_TOKEN_EXPIRED",
                    status_code=502,
                )
            if resp.status_code >= 400:
                raise AppError(
                    f"DocuSign sandbox returned HTTP {resp.status_code}: {resp.text[:300]}",
                    code="DOCUSIGN_API_ERROR",
                    status_code=502,
                )
            data = resp.json()
            return EnvelopeCreatedResult(
                provider_envelope_id=data["envelopeId"],
                status=data.get("status", "sent"),
                raw_response=data,
            )

    async def update_recipient_name(
        self,
        *,
        envelope_id: str,
        recipient_id: str,
        recipient_email: str,
        recipient_name: str,
        client_user_id: str,
        credentials: dict[str, Any],
    ) -> None:
        """Update a signer's authorized signatory name on a live DocuSign envelope.

        DocuSign requires `views/recipient`'s `userName` to match the envelope recipient name.
        """
        account_id = (credentials.get("account_id") or "").strip()
        access_token = (credentials.get("access_token") or "").strip()
        base_url = (credentials.get("base_url") or "https://demo.docusign.net/restapi").rstrip("/")
        url = f"{base_url}/v2.1/accounts/{account_id}/envelopes/{envelope_id}/recipients"
        body = {
            "signers": [
                {
                    "recipientId": recipient_id,
                    "email": recipient_email,
                    "name": recipient_name,
                    "clientUserId": client_user_id,
                }
            ]
        }
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.put(
                url,
                headers={"Authorization": f"Bearer {access_token}"},
                json=body,
            )
            if resp.status_code == 401:
                raise AppError(
                    "DocuSign sandbox token expired. Reconnect DocuSign in Integrations.",
                    code="DOCUSIGN_TOKEN_EXPIRED",
                    status_code=502,
                )
            if resp.status_code >= 400:
                raise AppError(
                    f"Could not update signatory name in DocuSign (HTTP {resp.status_code}): "
                    f"{resp.text[:250]}",
                    code="DOCUSIGN_UPDATE_ERROR",
                    status_code=502,
                )

    async def create_recipient_view(
        self,
        *,
        envelope_id: str,
        recipient_email: str,
        recipient_name: str,
        client_user_id: str,
        return_url: str,
        credentials: dict[str, Any],
    ) -> str:
        """Create an embedded DocuSign signing session URL for a verified recipient."""
        account_id = (credentials.get("account_id") or "").strip()
        access_token = (credentials.get("access_token") or "").strip()
        base_url = (credentials.get("base_url") or "https://demo.docusign.net/restapi").rstrip("/")
        if not account_id or not access_token:
            raise AppError(
                "DocuSign credentials missing.",
                code="DOCUSIGN_CREDENTIALS_MISSING",
                status_code=422,
            )
        url = f"{base_url}/v2.1/accounts/{account_id}/envelopes/{envelope_id}/views/recipient"
        body = {
            "returnUrl": return_url,
            "authenticationMethod": "email",
            "email": recipient_email,
            "userName": recipient_name,
            "clientUserId": client_user_id,
        }
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(
                url,
                headers={"Authorization": f"Bearer {access_token}"},
                json=body,
            )
            if resp.status_code == 401:
                raise AppError(
                    "DocuSign sandbox token expired. Reconnect DocuSign in Integrations.",
                    code="DOCUSIGN_TOKEN_EXPIRED",
                    status_code=502,
                )
            if resp.status_code >= 400:
                raise AppError(
                    f"DocuSign signing view returned HTTP {resp.status_code}: {resp.text[:300]}",
                    code="DOCUSIGN_VIEW_ERROR",
                    status_code=502,
                )
            data = resp.json()
            signing_url = data.get("url")
            if not signing_url:
                raise AppError(
                    "DocuSign did not return an embedded signing URL.",
                    code="DOCUSIGN_VIEW_ERROR",
                    status_code=502,
                )
            return signing_url

    async def get_envelope_recipients(
        self,
        *,
        envelope_id: str,
        credentials: dict[str, Any],
    ) -> list[dict[str, Any]]:
        """Fetch live signer statuses from DocuSign Demo API."""
        account_id = (credentials.get("account_id") or "").strip()
        access_token = (credentials.get("access_token") or "").strip()
        base_url = (credentials.get("base_url") or "https://demo.docusign.net/restapi").rstrip("/")
        url = f"{base_url}/v2.1/accounts/{account_id}/envelopes/{envelope_id}/recipients"
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.get(url, headers={"Authorization": f"Bearer {access_token}"})
            if resp.status_code >= 400:
                raise AppError(
                    f"DocuSign status check returned HTTP {resp.status_code}: {resp.text[:250]}",
                    code="DOCUSIGN_STATUS_ERROR",
                    status_code=502,
                )
            return resp.json().get("signers") or []

    async def download_combined_pdf(
        self,
        *,
        envelope_id: str,
        credentials: dict[str, Any],
    ) -> bytes | None:
        """Download the executed combined PDF from DocuSign once completed."""
        account_id = (credentials.get("account_id") or "").strip()
        access_token = (credentials.get("access_token") or "").strip()
        base_url = (credentials.get("base_url") or "https://demo.docusign.net/restapi").rstrip("/")
        url = f"{base_url}/v2.1/accounts/{account_id}/envelopes/{envelope_id}/documents/combined"
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.get(url, headers={"Authorization": f"Bearer {access_token}"})
            if resp.status_code == 200 and resp.content.startswith(b"%PDF-"):
                return resp.content
        return None

    def verify_webhook(self, headers: dict[str, str], raw_body: bytes, secret: str) -> bool:
        sig = headers.get("x-docusign-signature-1") or headers.get("X-DocuSign-Signature-1") or ""
        if not secret or not sig:
            return False
        expected = base64.b64encode(
            hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).digest()
        ).decode("ascii")
        return hmac.compare_digest(sig, expected)


class ExternalHttpSignatureAdapter(SandboxSignatureAdapter):
    """Provider adapter shell for Leegality, Digio, and eMudhra webhooks."""

    def __init__(self, provider_code: str) -> None:
        self.provider_code = provider_code

    def verify_webhook(self, headers: dict[str, str], raw_body: bytes, secret: str) -> bool:
        sig = headers.get("x-leegality-signature") or headers.get("x-signature-hmac") or ""
        if not secret:
            return False
        expected = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
        return hmac.compare_digest(sig, expected)


def get_signature_adapter(provider_code: str) -> SignatureProviderAdapter:
    code = provider_code.lower()
    if code == "sandbox":
        return SandboxSignatureAdapter()
    if code == "docusign":
        return DocuSignSandboxAdapter()
    return ExternalHttpSignatureAdapter(code)
