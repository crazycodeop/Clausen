import hashlib
import hmac
from dataclasses import dataclass
from typing import Any, Protocol

from app.core.security import uuid7
from app.modules.templates.renderer import render_pdf_bytes


@dataclass
class EnvelopeCreatedResult:
    provider_envelope_id: str
    status: str = "sent"


class SignatureProviderAdapter(Protocol):
    provider_code: str

    def create_envelope(
        self, title: str, participants: list[dict[str, Any]]
    ) -> EnvelopeCreatedResult: ...

    def verify_webhook(self, headers: dict[str, str], raw_body: bytes, secret: str) -> bool: ...

    def generate_signed_pdf(
        self, title: str, original_text: str, signers: list[str], is_sandbox: bool
    ) -> tuple[bytes, bytes]: ...


class SandboxSignatureAdapter:
    """Built-in deterministic simulator for sequential/parallel signing flows."""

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
            return True  # Sandbox webhooks without secret allowed only for sandbox provider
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


class ExternalHttpSignatureAdapter(SandboxSignatureAdapter):
    """Provider adapter shell for DocuSign, Leegality, Digio, and eMudhra."""

    def __init__(self, provider_code: str) -> None:
        self.provider_code = provider_code

    def verify_webhook(self, headers: dict[str, str], raw_body: bytes, secret: str) -> bool:
        sig = (
            headers.get("x-docusign-signature-1")
            or headers.get("x-leegality-signature")
            or headers.get("x-signature-hmac")
            or ""
        )
        if not secret:
            return False
        expected = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
        return hmac.compare_digest(sig, expected)


def get_signature_adapter(provider_code: str) -> SignatureProviderAdapter:
    code = provider_code.lower()
    if code == "sandbox":
        return SandboxSignatureAdapter()
    return ExternalHttpSignatureAdapter(code)
