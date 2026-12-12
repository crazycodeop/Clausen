# Provider-Independent Integration Architecture

**Document Status:** Phase 0 Baseline  
**Modules:** `backend/app/modules/integrations`, `backend/app/integrations/*`, `backend/app/modules/signatures`  
**Core Principle:** Domain modules interact only with abstract adapter protocols (`Protocol` / ABC). Swapping or adding providers requires zero changes to core business logic.

---

## 1. Integration Categories & Provider Registry

| Category | Supported / Planned Providers | Adapter Interface |
| :--- | :--- | :--- |
| **LLM Inference** | Groq (Default), OpenAI, Azure OpenAI, OpenRouter, Ollama / vLLM (OpenAI-compat) | `LLMProviderAdapter` |
| **Text Embeddings** | Google Gemini Embedding, HuggingFace Inference, OpenAI-compat, Local ONNX (Docker only) | `EmbeddingProviderAdapter` |
| **Digital Signatures** | Sandbox Simulator (Dev/Test), DocuSign, Leegality, Digio, eMudhra | `SignatureProviderAdapter` |
| **Object Storage** | MinIO (Local), Cloudflare R2 (Hosted), AWS S3 | `StorageProviderAdapter` |
| **Transactional Email** | Resend (Primary), Brevo (Secondary/Fallback), Generic SMTP | `EmailProviderAdapter` |
| **OAuth Identity** | Google OIDC (extensible to Microsoft Entra ID) | `OAuthProviderAdapter` |
| **Outbound Webhooks** | Custom Org HTTP Endpoints (HMAC-SHA256 signed) | `WebhookDispatcher` |

---

## 2. Credential Security & Lifecycle

1. **Tenant Ownership:** Organizations configure their own credentials in Settings -> Integrations (`integration_credentials`).
2. **Encryption at Rest:** Credentials JSON payload is serialized and encrypted via AES-256-GCM using `INTEGRATION_ENCRYPTION_KEY` with per-record nonce and tenant `AAD`.
3. **Write-Only Secret Policy:** API responses return **masked indicators only** (e.g., `api_key_hint: "gsk_...9x2A"`, `has_secret: true`). Raw secrets are NEVER returned to the frontend or written to `integration_logs`.
4. **Connection Testing:** `POST /integrations/{id}/test` decrypts in-memory inside the service, runs a lightweight non-destructive provider check (e.g., `GET /models`, sandbox auth check, or SMTP NOOP), records latency/status in `integration_logs`, and discards plaintext immediately.
5. **Rotation & Revocation:** Updating credentials rotates ciphertext atomically; revoking sets `status='revoked'`, immediately disabling outbound adapter calls for that credential.

---

## 3. Digital Signature Engine (`signatures`)

### 3.1 `SignatureProviderAdapter` Contract
```python
class SignatureProviderAdapter(Protocol):
    provider_code: str
    def test_connection(self, creds: dict, config: dict) -> ConnectionTestResult: ...
    def create_envelope(self, creds: dict, req: EnvelopePayload) -> EnvelopeCreatedResult: ...
    def send_reminder(self, creds: dict, envelope_id: str) -> None: ...
    def void_envelope(self, creds: dict, envelope_id: str, reason: str) -> None: ...
    def verify_webhook(self, headers: dict, raw_body: bytes, creds: dict) -> WebhookVerificationResult: ...
    def parse_webhook(self, payload: dict) -> NormalizedSignatureEvent: ...
    def download_signed_artifacts(self, creds: dict, envelope_id: str) -> SignedArtifacts: ...
```

### 3.2 Sandbox vs. Production Compliance Guardrails
- Every `signature_providers` record carries `environment: 'sandbox' | 'production'`.
- Built-in **Sandbox Signature Adapter** simulates sequential/parallel signing flows locally without external API keys for automated testing and onboarding demos.
- **Mandatory Legal Disclaimer Rule:** Any signature request executed with `is_sandbox = true` or `provider_code = 'sandbox'` MUST be prominently badged in UI, API payloads, and PDF audit metadata as **`SANDBOX / NON-BINDING TEST SIGNATURE`**. It must NEVER be presented as a legally binding signature.

### 3.3 Webhook Reconciliation & Signed Document Archival
1. Provider posts status webhook to `POST /api/v1/webhooks/signatures/{provider_code}`.
2. Receiver verifies cryptographic signature and inserts `inbound_webhook_events` (`UNIQUE (provider_code, external_event_id)` for idempotency).
3. Async job updates `signature_participants` and `signature_requests.status`.
4. When status reaches `completed`: worker calls `download_signed_artifacts()`, uploads the signed PDF + audit certificate directly to S3/R2 as a new `document_version` (`source_type='signed_final'`), triggers `audit_logs`, and optionally advances an awaiting workflow node.

---

## 4. Email Provider Failover & Rate-Limit Protection

- Resend free tier allows **100 emails/day** (3,000/month); Brevo free tier allows **300 emails/day**.
- `EmailService` tracks daily send counts in Redis/DB (`email_logs`). If primary provider hits a daily quota or `429`:
  1. If an org or platform secondary provider (e.g., Brevo) is configured, fail over cleanly.
  2. Otherwise, mark `email_logs.status = 'deferred_quota'` and reschedule `outbox_events.next_attempt_at` for the next UTC day window (or prioritize security-critical auth emails—verification, password reset, MFA alerts—ahead of digest notifications!).
